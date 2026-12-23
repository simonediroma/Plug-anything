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

const SERVICE = { email: undefined, sub: "", common_name: "client-id.access" }; // a shared Access service token
const MCP_HEADERS = { "content-type": "application/json", accept: "application/json, text/event-stream" };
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

describe("owner rule: agent routes need the agent's own token (PR #62 review)", () => {
  // Every route an agent token opens; past the gate, a missing skill is the router's 404, never a 401.
  const AGENT_ROUTES: [string, string][] = [
    ["POST", "/mcp"], ["POST", "/s/a/mcp"], ["GET", "/v0.1/servers"], ["GET", "/v0/servers"], ["GET", "/v0/servers/x"],
    ["GET", "/s/a/server.json"], ["GET", "/.well-known/agent-skills/index.json"], ["GET", "/.well-known/agent-skills/a/SKILL.md"],
    ["GET", "/skills/a/export/cursor"],
  ];
  const req = (method: string, headers: Record<string, string>): RequestInit =>
    method === "POST" ? { method, headers: { ...MCP_HEADERS, ...headers }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) } : { method, headers };

  it("a valid token opens every agent route, with or without the shared service token", async () => {
    const { token } = await createAgentToken(env, "a", "x");
    const svc = await jwt(SERVICE);
    for (const [method, path] of AGENT_ROUTES) {
      for (const extra of [{}, { "cf-access-jwt-assertion": svc }] as Record<string, string>[]) {
        const res = await call(company, path, req(method, { authorization: `Bearer ${token}`, ...extra }));
        expect(res.status, `${method} ${path}`).not.toBe(401);
      }
    }
  });

  it("a revoked agent is cut off on every route, with and without the shared service token", async () => {
    const { id, token } = await createAgentToken(env, "a", "x");
    await revokeAgentToken(env, id);
    const svc = await jwt(SERVICE);
    for (const [method, path] of [...AGENT_ROUTES, ["GET", "/"], ["GET", "/skills/a"], ["GET", "/admin/agents"], ["POST", "/admin/ingest"]] as [string, string][]) {
      for (const headers of [{ authorization: `Bearer ${token}` }, { authorization: `Bearer ${token}`, "cf-access-jwt-assertion": svc }, { "cf-access-jwt-assertion": svc }] as Record<string, string>[]) {
        const res = await call(company, path, req(method, headers));
        expect(res.status, `${method} ${path} ${Object.keys(headers)}`).toBe(401);
      }
    }
  });

  it("a service-token JWT alone opens /health only", async () => {
    const svc = { "cf-access-jwt-assertion": await jwt(SERVICE) };
    expect((await call(company, "/health", { headers: svc })).status).toBe(200);
    for (const [method, path] of [...AGENT_ROUTES, ["GET", "/"], ["GET", "/docs/connect"], ["GET", "/admin/agents"], ["POST", "/admin/ingest"], ["POST", "/admin/retest"]] as [string, string][]) {
      expect((await call(company, path, req(method, svc))).status, `${method} ${path}`).toBe(401);
    }
  });

  it("owner option A: POST /admin/ingest and /admin/retest take a service token plus a valid INGEST_TOKEN", async () => {
    const svc = await jwt(SERVICE);
    const post = (path: string, headers: Record<string, string>) => call(company, path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: "{}" });
    for (const path of ["/admin/ingest", "/admin/retest"]) {
      // Both credentials: past the gate and the handler's token check (the empty body is then a 400, never a 401).
      expect((await post(path, { "cf-access-jwt-assertion": svc, authorization: "Bearer test-token" })).status, path).not.toBe(401);
      expect((await post(path, { "cf-access-jwt-assertion": svc })).status, path).toBe(401);
      expect((await post(path, { "cf-access-jwt-assertion": svc, authorization: "Bearer wrong-token" })).status, path).toBe(401);
      expect((await post(path, { authorization: "Bearer test-token" })).status, path).toBe(401);
    }
    const { token } = await createAgentToken(env, "a", "x");
    for (const path of ["/admin/ingest", "/admin/retest"]) expect((await post(path, { authorization: `Bearer ${token}` })).status, path).toBe(401);
  });

  it("the exemption covers only POST on those two exact paths", async () => {
    const headers = { "cf-access-jwt-assertion": await jwt(SERVICE), authorization: "Bearer test-token" };
    for (const [method, path] of [["GET", "/admin/ingest"], ["PUT", "/admin/ingest"], ["GET", "/admin/retest"], ["POST", "/admin/ingest/"], ["POST", "/admin/retest/x"],
      ["POST", "//admin/ingest"], ["POST", "/admin/%69ngest"], ["POST", "/admin/agents"], ["GET", "/admin/stats"], ["POST", "/mcp"]]) {
      expect((await call(company, path!, { method, headers })).status, `${method} ${path}`).toBe(401);
    }
  });

  it("a person's JWT opens every route and ignores an unrelated Bearer header", async () => {
    const person = await jwt();
    for (const authorization of ["Bearer some-oauth-token", `Bearer pa_agt_${"C".repeat(43)}`]) {
      const res = await call(company, "/mcp", req("POST", { "cf-access-jwt-assertion": person, authorization }));
      expect(res.status, authorization).toBe(200);
      expect((await call(company, "/", { headers: { "cf-access-jwt-assertion": person, authorization } })).status).toBe(200);
    }
  });
});

describe("failed token attempts are rate limited per IP", () => {
  const from = (ip: string, token: string) => ({ ...mcpInit(token), headers: { ...MCP_HEADERS, authorization: `Bearer ${token}`, "cf-connecting-ip": ip } });
  const bad = `pa_agt_${"D".repeat(43)}`;

  it("30 failures a minute, then 429 in the central format before any D1 lookup; other IPs unaffected", async () => {
    for (let i = 0; i < 30; i++) expect((await call(company, "/mcp", from("203.0.113.9", bad))).status).toBe(401);
    const prepare = vi.spyOn(env.DB, "prepare");
    const res = await call(company, "/mcp", from("203.0.113.9", bad));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: { code: "rate_limited", message: expect.any(String) } });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(prepare.mock.calls.some(([sql]) => sql.includes("agent_tokens"))).toBe(false);
    expect((await call(company, "/mcp", from("203.0.113.10", bad))).status).toBe(401);
  });

  it("successes are not counted: valid agents behind one NAT keep working", async () => {
    const { token } = await createAgentToken(env, "a", "x");
    for (let i = 0; i < 40; i++) expect((await call(company, "/v0.1/servers", { headers: { authorization: `Bearer ${token}`, "cf-connecting-ip": "198.51.100.1" } })).status).toBe(200);
    expect((await call(company, "/mcp", from("198.51.100.1", bad))).status).toBe(401);
  });

  it("the JWT path and public mode never touch the failure counter", async () => {
    const get = vi.spyOn(env.CACHE, "get");
    await call(company, "/mcp", { ...mcpInit("x"), headers: { ...MCP_HEADERS, "cf-access-jwt-assertion": await jwt() } });
    await call(env, "/mcp", mcpInit(bad));
    expect(get.mock.calls.some(([k]) => String(k).includes("agent-token-fail"))).toBe(false);
  });
});

describe("usage logging", () => {
  it("logs one event per MCP request with the token id and method (never the token); last_used_at at most once a minute", async () => {
    const { id, token } = await createAgentToken(env, "a", "x");
    const points: AnalyticsEngineDataPoint[] = [];
    vi.spyOn(env.AGENT_LOG, "writeDataPoint").mockImplementation((p) => void points.push(p!));
    await call(company, "/mcp", mcpInit(token));
    expect(points).toHaveLength(1);
    expect(points[0]!.blobs![6]).toBe("tools/list#ok");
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

  it("needs a person's Access JWT: 401 without, with a service token or with an agent token", async () => {
    expect((await call(company, "/admin/agents")).status).toBe(401);
    const svc = await access(SERVICE);
    expect((await call(company, "/admin/agents", { headers: svc })).status).toBe(401);
    expect((await call(company, "/admin/agents", form({ name: "a" }, svc))).status).toBe(401);
    const { token } = await createAgentToken(env, "a", "x");
    expect((await call(company, "/admin/agents", { headers: { authorization: `Bearer ${token}` } })).status).toBe(401);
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

  it("refuses posts without Origin unless Sec-Fetch-Site is same-origin", async () => {
    const h = await access();
    const noOrigin = (extra: Record<string, string>) => ({ method: "POST", headers: { ...h, "content-type": "application/x-www-form-urlencoded", ...extra }, body: "name=a" });
    expect((await call(company, "/admin/agents", noOrigin({}))).status).toBe(403);
    expect((await call(company, "/admin/agents", noOrigin({ "sec-fetch-site": "same-site" }))).status).toBe(403);
    expect((await call(company, "/admin/agents", noOrigin({ "sec-fetch-site": "same-origin" }))).status).toBe(200);
    expect((await call(company, "/admin/agents/revoke", { ...noOrigin({}), body: `id=${crypto.randomUUID()}` })).status).toBe(403);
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
