import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgentToken, hashToken, revokeAgentToken, verifyAgentToken } from "../src/agents/store";
import worker from "../src/index";
import { fakeAiAndVectorize } from "./fakes";

// M23 (CR-9): per-agent tokens on the MCP routes of a company instance. Access JWTs signed with keys generated here.
const TEAM = "acme.cloudflareaccess.com";
const AUD = "aud-tag-123";
const CERTS = `https://${TEAM}/cdn-cgi/access/certs`;
const ORIGIN = "http://localhost:8787"; // APP_URL in [vars]
// Never assign through the test env proxy (lesson M16).
const withVars = (vars: Record<string, string | undefined>) =>
  Object.create(env, Object.fromEntries(Object.entries(vars).map(([k, value]) => [k, { value }]))) as Env;
const company = withVars({ INSTANCE_MODE: "company", ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD });

const b64url = (data: ArrayBuffer | string) =>
  btoa(typeof data === "string" ? data : String.fromCharCode(...new Uint8Array(data)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

let key: { privateKey: CryptoKey; jwk: JsonWebKey };
async function jwt(claims: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  const body = { aud: [AUD], iss: `https://${TEAM}`, sub: "user-1", email: "ana@acme.test", nbf: now - 10, exp: now + 300, ...claims };
  const input = `${b64url(JSON.stringify({ alg: "RS256", kid: "k1", typ: "JWT" }))}.${b64url(JSON.stringify(body))}`;
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key.privateKey, new TextEncoder().encode(input));
  return `${input}.${b64url(sig)}`;
}

beforeEach(async () => {
  fakeAiAndVectorize();
  if (!key) {
    const pair = (await crypto.subtle.generateKey(
      { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;
    key = { privateKey: pair.privateKey, jwk: { ...((await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey), kid: "k1" } as JsonWebKey };
  }
  await env.DB.exec("DELETE FROM agent_tokens");
  for (const k of (await env.CACHE.list()).keys) await env.CACHE.delete(k.name);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url !== CERTS) throw new Error(`unexpected fetch ${url}`);
    return Response.json({ keys: [key.jwk] });
  });
});
afterEach(() => vi.restoreAllMocks());

async function call(e: Env, path: string, init: RequestInit = {}) {
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(`${ORIGIN}${path}`, init) as Request<unknown, IncomingRequestCfProperties>, e, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

const mcpInit = (token: string): RequestInit => ({
  method: "POST",
  headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
});

const form = (fields: Record<string, string>, headers: Record<string, string> = {}): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/x-www-form-urlencoded", origin: ORIGIN, ...headers },
  body: new URLSearchParams(fields).toString(),
});

describe("agent token store", () => {
  it("creates pa_agt_ + 32 random bytes base64url and stores only the SHA-256 hex hash", async () => {
    const { id, token } = await createAgentToken(env, "  ci-bot  ", "ana@acme.test");
    expect(token).toMatch(/^pa_agt_[A-Za-z0-9_-]{43}$/);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    const row = await env.DB.prepare("SELECT * FROM agent_tokens WHERE id = ?").bind(id).first<Record<string, unknown>>();
    expect(row).toMatchObject({ name: "ci-bot", created_by: "ana@acme.test", token_hash: await hashToken(token), last_used_at: null, revoked_at: null });
    expect(row!.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(row)).not.toContain(token.slice(7));
    const other = await createAgentToken(env, "b", "x");
    expect(other.token).not.toBe(token);
  });

  it("verifies a valid token; refuses unknown, revoked and malformed ones with 401", async () => {
    const { id, token } = await createAgentToken(env, "a", "x");
    await expect(verifyAgentToken(env, `Bearer ${token}`)).resolves.toBe(id);
    await expect(verifyAgentToken(env, `bearer ${token}`)).resolves.toBe(id);
    const unknown = `pa_agt_${"A".repeat(43)}`;
    for (const h of [`Bearer ${unknown}`, `Bearer ${token}x`, `Bearer ${token.slice(0, -1)}`, token, "Basic abc", "Bearer ", `Bearer pa_agt_${"!".repeat(43)}`]) {
      await expect(verifyAgentToken(env, h), h).rejects.toMatchObject({ code: "unauthorized", status: 401 });
    }
    expect(await revokeAgentToken(env, id)).toBe(true);
    await expect(verifyAgentToken(env, `Bearer ${token}`)).rejects.toMatchObject({ code: "unauthorized", status: 401 });
  });

  it("compares the hash in constant time", async () => {
    const { token } = await createAgentToken(env, "a", "x");
    const spy = vi.spyOn(crypto.subtle, "timingSafeEqual");
    await verifyAgentToken(env, `Bearer ${token}`);
    expect(spy).toHaveBeenCalledOnce();
  });

  it("revocation is set once and never cleared; unknown ids are false", async () => {
    const { id } = await createAgentToken(env, "a", "x");
    await revokeAgentToken(env, id);
    const first = await env.DB.prepare("SELECT revoked_at FROM agent_tokens WHERE id = ?").bind(id).first<string>("revoked_at");
    await new Promise((r) => setTimeout(r, 5));
    expect(await revokeAgentToken(env, id)).toBe(true);
    expect(await env.DB.prepare("SELECT revoked_at FROM agent_tokens WHERE id = ?").bind(id).first<string>("revoked_at")).toBe(first);
    expect(await revokeAgentToken(env, crypto.randomUUID())).toBe(false);
  });
});

describe("company gate with agent tokens", () => {
  it("accepts a valid token on /mcp and /s/<id>/mcp without an Access JWT", async () => {
    const { token } = await createAgentToken(env, "a", "x");
    const res = await call(company, "/mcp", mcpInit(token));
    expect(res.status).toBe(200);
    // /s/<id>/mcp: past the gate, an unknown skill is the router's 404, not a 401.
    expect((await call(company, "/s/nope/mcp", mcpInit(token))).status).toBe(404);
  });

  it.each([
    ["revoked", async () => {
      const { id, token } = await createAgentToken(env, "a", "x");
      await revokeAgentToken(env, id);
      return token;
    }],
    ["unknown", async () => `pa_agt_${"B".repeat(43)}`],
    ["malformed", async () => "pa_agt_short"],
  ])("answers 401 in the central format for a %s token, never echoing it", async (_n, make) => {
    const token = await make();
    for (const path of ["/mcp", "/s/a/mcp"]) {
      const res = await call(company, path, mcpInit(token));
      expect(res.status, path).toBe(401);
      const text = await res.text();
      expect(JSON.parse(text)).toEqual({ error: { code: "unauthorized", message: expect.any(String) } });
      expect(text).not.toContain(token);
    }
  });

  it("a valid token on any other route is still 401 (Access required)", async () => {
    const { token } = await createAgentToken(env, "a", "x");
    const auth = { authorization: `Bearer ${token}` };
    for (const [method, path] of [["GET", "/"], ["GET", "/health"], ["GET", "/admin/agents"], ["GET", "/skills/a"], ["GET", "/mcp/"], ["POST", "/admin/ingest"]]) {
      const res = await call(company, path!, { method, headers: auth });
      expect(res.status, `${method} ${path}`).toBe(401);
    }
  });

  it("an Access JWT alone still opens /mcp", async () => {
    const res = await call(company, "/mcp", { ...mcpInit("x"), headers: { "cf-access-jwt-assertion": await jwt(), "content-type": "application/json", accept: "application/json, text/event-stream" } });
    expect(res.status).toBe(200);
  });

  it("public mode ignores tokens: /mcp stays open, no D1 lookup", async () => {
    const spy = vi.spyOn(env.DB, "prepare");
    const res = await call(env, "/mcp", mcpInit("garbage"));
    expect(res.status).toBe(200);
    expect(spy.mock.calls.some(([sql]) => sql.includes("agent_tokens"))).toBe(false);
  });
});

describe("usage logging", () => {
  it("logs one event per MCP request with the token id and method (never the token); last_used_at at most once a minute", async () => {
    const { id, token } = await createAgentToken(env, "a", "x");
    const points: AnalyticsEngineDataPoint[] = [];
    vi.spyOn(env.AGENT_LOG, "writeDataPoint").mockImplementation((p) => void points.push(p!));
    await call(company, "/mcp", mcpInit(token));
    expect(points).toHaveLength(1);
    expect(points[0]!.blobs![6]).toBe("tools/list");
    expect(points[0]!.blobs![10]).toBe(id);
    expect(JSON.stringify(points)).not.toContain(token.slice(7));
    const used = await env.DB.prepare("SELECT last_used_at FROM agent_tokens WHERE id = ?").bind(id).first<string>("last_used_at");
    expect(used).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const writes = vi.spyOn(env.DB, "prepare");
    await call(company, "/mcp", mcpInit(token));
    expect(points).toHaveLength(2);
    expect(writes.mock.calls.filter(([sql]) => sql.startsWith("UPDATE agent_tokens SET last_used_at")).length).toBe(0);
    // After the minute (KV marker gone), the next call writes again.
    await env.CACHE.delete(`agent-token-used:${id}`);
    await call(company, "/mcp", mcpInit(token));
    expect(writes.mock.calls.filter(([sql]) => sql.startsWith("UPDATE agent_tokens SET last_used_at")).length).toBe(1);
  });

  it("Access-authenticated requests log no token id", async () => {
    const points: AnalyticsEngineDataPoint[] = [];
    vi.spyOn(env.AGENT_LOG, "writeDataPoint").mockImplementation((p) => void points.push(p!));
    await call(company, "/mcp", { ...mcpInit("x"), headers: { "cf-access-jwt-assertion": await jwt(), "content-type": "application/json", accept: "application/json, text/event-stream" } });
    expect(points[0]!.blobs![10]).toBe("");
  });
});

describe("/admin/agents", () => {
  const access = async (claims: Record<string, unknown> = {}) => ({ "cf-access-jwt-assertion": await jwt(claims) });

  it("public mode: every route answers 404", async () => {
    expect((await call(env, "/admin/agents")).status).toBe(404);
    expect((await call(env, "/admin/agents", form({ name: "a" }))).status).toBe(404);
    expect((await call(env, "/admin/agents/revoke", form({ id: crypto.randomUUID() }))).status).toBe(404);
  });

  it("needs Access (401 without), refuses agent tokens and Access service tokens", async () => {
    expect((await call(company, "/admin/agents")).status).toBe(401);
    const svc = await access({ email: undefined, sub: "", common_name: "client.access" });
    expect((await call(company, "/admin/agents", { headers: svc })).status).toBe(403);
    expect((await call(company, "/admin/agents", form({ name: "a" }, svc))).status).toBe(403);
  });

  it("creates a token, shows it once on the response page, and lists it escaped without the token", async () => {
    const res = await call(company, "/admin/agents", form({ name: "<b>bot</b>" }, await access()));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
    const page = await res.text();
    const token = page.match(/pa_agt_[A-Za-z0-9_-]{43}/)![0];
    expect(page).toContain("&lt;b&gt;bot&lt;/b&gt;");
    expect(page).not.toContain("<b>bot</b>");

    const list = await call(company, "/admin/agents", { headers: await access() });
    expect(list.status).toBe(200);
    expect(list.headers.get("cache-control")).toBe("private, no-store");
    const html = await list.text();
    expect(html).toContain('name="robots" content="noindex');
    expect(html).toContain("&lt;b&gt;bot&lt;/b&gt;");
    expect(html).toContain("ana@acme.test");
    expect(html).not.toContain(token);
    expect(html).not.toContain(await hashToken(token));
  });

  it("records the creator as email, or sub without one", async () => {
    await call(company, "/admin/agents", form({ name: "a" }, await access({ email: undefined, sub: "user-7" })));
    expect(await env.DB.prepare("SELECT created_by FROM agent_tokens").first<string>("created_by")).toBe("user-7");
  });

  it.each([["empty", "   "], ["too long", "x".repeat(81)], ["missing", undefined]])("rejects a %s name with 400", async (_n, name) => {
    const res = await call(company, "/admin/agents", form(name === undefined ? {} : { name }, await access()));
    expect(res.status).toBe(400);
    expect(await env.DB.prepare("SELECT count(*) AS n FROM agent_tokens").first<number>("n")).toBe(0);
  });

  it("refuses cross-origin posts with 403", async () => {
    const h = await access();
    expect((await call(company, "/admin/agents", form({ name: "a" }, { ...h, origin: "https://evil.test" }))).status).toBe(403);
    expect((await call(company, "/admin/agents", form({ name: "a" }, { ...h, "sec-fetch-site": "cross-site" }))).status).toBe(403);
    const { id } = await createAgentToken(env, "a", "x");
    expect((await call(company, "/admin/agents/revoke", form({ id }, { ...h, origin: "https://evil.test" }))).status).toBe(403);
    expect(await env.DB.prepare("SELECT count(*) AS n FROM agent_tokens WHERE revoked_at IS NULL").first<number>("n")).toBe(1);
  });

  it("revokes with 303 to /admin/agents; 400 malformed id; 404 unknown id", async () => {
    const h = await access();
    const { id, token } = await createAgentToken(env, "a", "x");
    const res = await call(company, "/admin/agents/revoke", form({ id }, h));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/admin/agents");
    expect((await call(company, "/mcp", mcpInit(token))).status).toBe(401);
    expect((await call(company, "/admin/agents/revoke", form({ id: "nope" }, h))).status).toBe(400);
    expect((await call(company, "/admin/agents/revoke", form({ id: crypto.randomUUID() }, h))).status).toBe(404);
    const html = await (await call(company, "/admin/agents", { headers: h })).text();
    expect(html).toMatch(/Revoked/);
  });
});
