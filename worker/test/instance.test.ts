import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { verifyAccessJwt } from "../src/lib/access";
import { routes } from "../src/routes";
import { fakeAiAndVectorize } from "./fakes";

// M22 (CR-9): company instance mode. Cloudflare Access JWTs signed with test keys generated here.
const TEAM = "acme.cloudflareaccess.com";
const AUD = "aud-tag-123";
const CERTS = `https://${TEAM}/cdn-cgi/access/certs`;
// Never assign through the test env proxy (lesson M16): a derived object keeps the real bindings.
const withVars = (vars: Record<string, string | undefined>) =>
  Object.create(env, Object.fromEntries(Object.entries(vars).map(([k, value]) => [k, { value }]))) as Env;
const COMPANY = { INSTANCE_MODE: "company", ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD };
const company = withVars(COMPANY);

const b64url = (data: ArrayBuffer | string) =>
  btoa(typeof data === "string" ? data : String.fromCharCode(...new Uint8Array(data)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

async function keyPair(kid: string) {
  const pair = (await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as JsonWebKey;
  return { kid, privateKey: pair.privateKey, jwk: { ...jwk, kid, alg: "RS256", use: "sig" } };
}

type Key = Awaited<ReturnType<typeof keyPair>>;
let main: Key;
let other: Key;

async function sign(key: Key, claims: Record<string, unknown>, header: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  const body = { aud: [AUD], iss: `https://${TEAM}`, sub: "user-1", email: "ana@acme.test", iat: now, nbf: now - 10, exp: now + 300, ...claims };
  const input = `${b64url(JSON.stringify({ alg: "RS256", kid: key.kid, typ: "JWT", ...header }))}.${b64url(JSON.stringify(body))}`;
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key.privateKey, new TextEncoder().encode(input));
  return `${input}.${b64url(sig)}`;
}

let certFetches = 0;
let published: Key[] = [];

beforeEach(async () => {
  fakeAiAndVectorize();
  main ??= await keyPair("k1");
  other ??= await keyPair("k2");
  published = [main];
  certFetches = 0;
  await env.CACHE.delete(`access:certs:${TEAM}`);
  await env.CACHE.delete(`access:certs-attempt:${TEAM}`);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url !== CERTS) throw new Error(`unexpected fetch ${url}`);
    certFetches++;
    return Response.json({ keys: published.map((k) => k.jwk) });
  });
});
afterEach(() => vi.restoreAllMocks());

async function call(e: Env, path: string, init: RequestInit = {}) {
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(`http://x${path}`, init) as Request<unknown, IncomingRequestCfProperties>, e, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

describe("verifyAccessJwt", () => {
  it("accepts a valid token and returns the identity from its claims", async () => {
    const id = await verifyAccessJwt(company, await sign(main, {}));
    expect(id).toEqual({ sub: "user-1", email: "ana@acme.test", serviceToken: false });
  });

  it("marks service tokens (no email, common_name set)", async () => {
    const id = await verifyAccessJwt(company, await sign(main, { email: undefined, sub: "", common_name: "client-id.access" }));
    expect(id).toEqual({ sub: "client-id.access", serviceToken: true });
  });

  it.each([
    ["wrong aud", { aud: ["someone-else"] }],
    ["wrong iss", { iss: "https://evil.cloudflareaccess.com" }],
    ["no exp", { exp: undefined }],
  ])("rejects a token that is %s", async (_name, claims) => {
    await expect(verifyAccessJwt(company, await sign(main, claims))).rejects.toMatchObject({ code: "unauthorized", status: 401 });
  });

  // Time claims are built from a frozen clock: computed from the real clock at collection time, a claim "61 s ahead"
  // fell inside the leeway once the file had run for more than a second (flaky ~1 run in 3).
  describe("exp/nbf with a 60 s clock-skew leeway (frozen clock)", () => {
    const NOW = 1_800_000_000; // seconds
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(NOW * 1000);
    });
    afterEach(() => vi.useRealTimers());

    it.each([
      ["exp exactly 60 s ago", { exp: NOW - 60 }],
      ["exp 61 s ago", { exp: NOW - 61 }],
      ["nbf 61 s ahead", { nbf: NOW + 61 }],
    ])("rejects %s", async (_name, claims) => {
      await expect(verifyAccessJwt(company, await sign(main, claims))).rejects.toMatchObject({ code: "unauthorized", status: 401 });
    });

    it.each([
      ["exp 59 s ago", { exp: NOW - 59 }],
      ["nbf exactly 60 s ahead", { nbf: NOW + 60 }],
      ["exp 30 s ago and nbf 30 s ahead", { exp: NOW - 30, nbf: NOW + 30 }],
    ])("accepts %s", async (_name, claims) => {
      await expect(verifyAccessJwt(company, await sign(main, claims))).resolves.toMatchObject({ sub: "user-1" });
    });
  });

  it("accepts aud as a string", async () => {
    await expect(verifyAccessJwt(company, await sign(main, { aud: AUD }))).resolves.toMatchObject({ sub: "user-1" });
  });

  it("rejects a wrong signature, a non-RS256 alg, garbage, and an unknown kid", async () => {
    const forged = (await sign(other, {}, { kid: "k1" })).split(".");
    await expect(verifyAccessJwt(company, forged.join("."))).rejects.toMatchObject({ code: "unauthorized" });
    await expect(verifyAccessJwt(company, await sign(main, {}, { alg: "HS256" }))).rejects.toMatchObject({ code: "unauthorized" });
    await expect(verifyAccessJwt(company, "not.a.jwt")).rejects.toMatchObject({ code: "unauthorized" });
    await expect(verifyAccessJwt(company, await sign(other, {}))).rejects.toMatchObject({ code: "unauthorized" });
  });

  it("caches certificates in KV and refetches once on an unknown kid (key rotation), at most once a minute", async () => {
    await verifyAccessJwt(company, await sign(main, {}));
    await verifyAccessJwt(company, await sign(main, {}));
    expect(certFetches).toBe(1);
    // Rotation inside the first minute: no refetch yet.
    published = [main, other];
    await expect(verifyAccessJwt(company, await sign(other, {}))).rejects.toMatchObject({ code: "unauthorized" });
    expect(certFetches).toBe(1);
    // A minute later (the attempt marker has expired) the unknown kid triggers one refetch.
    await env.CACHE.delete(`access:certs-attempt:${TEAM}`);
    await expect(verifyAccessJwt(company, await sign(other, {}))).resolves.toMatchObject({ sub: "user-1" });
    expect(certFetches).toBe(2);
  });

  it("keeps the once-a-minute refetch limit when the fetch fails or the KV entry is missing (fails closed meanwhile)", async () => {
    await verifyAccessJwt(company, await sign(main, {}));
    await env.CACHE.delete(`access:certs-attempt:${TEAM}`);
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => (certFetches++, new Response("down", { status: 503 })));
    for (let i = 0; i < 5; i++) {
      const k = await keyPair(`rand${i}`);
      await expect(verifyAccessJwt(company, await sign(k, {}))).rejects.toMatchObject({ code: "unauthorized" });
    }
    expect(certFetches).toBe(2); // the first fetch, then one failed refetch
    await env.CACHE.delete(`access:certs:${TEAM}`);
    for (let i = 0; i < 5; i++) await expect(verifyAccessJwt(company, await sign(main, {}))).rejects.toMatchObject({ code: "unauthorized" });
    expect(certFetches).toBe(2);
  });

  it("fails closed when the certificates can't be fetched", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("down", { status: 503 }));
    await expect(verifyAccessJwt(company, await sign(main, {}))).rejects.toMatchObject({ code: "unauthorized" });
  });
});

describe("company mode gate", () => {
  it("answers 401 unauthorized without the header, /health included, and never echoes the token", async () => {
    for (const path of ["/health", "/", "/mcp", "/robots.txt"]) {
      const res = await call(company, path);
      expect(res.status, path).toBe(401);
      expect(await res.json()).toEqual({ error: { code: "unauthorized", message: expect.any(String) } });
    }
    const token = await sign(main, { exp: 1 });
    const res = await call(company, "/health", { headers: { "cf-access-jwt-assertion": token } });
    expect(res.status).toBe(401);
    const text = await res.text();
    expect(text).not.toContain(token.split(".")[1]);
    expect(text).not.toContain("ana@acme.test");
  });

  it("lets a valid token through and marks every response private", async () => {
    const res = await call(company, "/health", { headers: { "cf-access-jwt-assertion": await sign(main, {}) } });
    expect(res.status).toBe(200);
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it.each([
    ["no team domain", { ACCESS_TEAM_DOMAIN: undefined }],
    ["no aud", { ACCESS_AUD: "" }],
    ["http team domain", { ACCESS_TEAM_DOMAIN: `http://${TEAM}` }],
    ["team domain with a path", { ACCESS_TEAM_DOMAIN: `${TEAM}/x` }],
  ])("fails closed with 500 instance_misconfigured when config is wrong (%s)", async (_name, patch) => {
    const res = await call(withVars({ ...COMPANY, ...patch }), "/health", { headers: { "cf-access-jwt-assertion": await sign(main, {}) } });
    expect(res.status).toBe(500);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("instance_misconfigured");
  });

  it("accepts the team domain as https://<host>", async () => {
    const res = await call(withVars({ ...COMPANY, ACCESS_TEAM_DOMAIN: `https://${TEAM}` }), "/health", {
      headers: { "cf-access-jwt-assertion": await sign(main, {}) },
    });
    expect(res.status).toBe(200);
  });

  it.each([
    ["a network error", () => Promise.reject(new TypeError("network"))],
    ["malformed keys", async () => Response.json({ keys: [null, 7, "x"] })],
  ])("answers in the central error format, with private headers, when the gate meets %s", async (_name, impl) => {
    vi.spyOn(globalThis, "fetch").mockImplementation(impl as never);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await call(company, "/health", { headers: { "cf-access-jwt-assertion": await sign(main, {}) } });
    expect([401, 500]).toContain(res.status);
    expect(await res.json()).toEqual({ error: { code: expect.any(String), message: expect.any(String) } });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it("maps any unexpected gate error to 500 internal in the central format", async () => {
    vi.spyOn(env.CACHE, "get").mockRejectedValue(new Error("KV 429"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await call(company, "/health", { headers: { "cf-access-jwt-assertion": await sign(main, {}) } });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: { code: "internal", message: "Internal error" } });
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
  });

  it("no route in the route table answers 2xx without a verified JWT", async () => {
    for (const r of routes) {
      const path = r.path.replace(/:(\w+)\+?/g, "a");
      for (const headers of [{} as Record<string, string>, { "cf-access-jwt-assertion": await sign(other, {}) }]) {
        const res = await call(company, path, { method: r.method, headers });
        expect(res.status, `${r.method} ${r.path}`).toBe(401);
      }
    }
    // Variants around the table: other methods, trailing slash, percent-encoding, twins, unknown paths.
    const variants: [string, string][] = [
      ["HEAD", "/health"], ["OPTIONS", "/health"], ["GET", "/health/"], ["GET", "//health"], ["GET", "/%68ealth"],
      ["GET", "/index.md"], ["GET", "/skills/a.md"], ["GET", "/docs/connect.md"], ["GET", "/nope"], ["PUT", "/mcp"],
      ["DELETE", "/s/a/mcp"], ["GET", "/styles.css"],
    ];
    for (const [method, path] of variants) {
      const res = await call(company, path, { method });
      expect(res.status, `${method} ${path}`).toBe(401);
      expect(res.headers.get("cache-control"), `${method} ${path}`).toBe("private, no-store");
    }
  });
});

describe("company mode private site", () => {
  const auth = async () => ({ headers: { "cf-access-jwt-assertion": await sign(main, {}) } });

  it("robots.txt disallows everything; sitemap.xml and llms.txt are 404", async () => {
    const robots = await call(company, "/robots.txt", await auth());
    expect(await robots.text()).toBe("User-agent: *\nDisallow: /\n");
    expect((await call(company, "/sitemap.xml", await auth())).status).toBe(404);
    expect((await call(company, "/llms.txt", await auth())).status).toBe(404);
  });

  it("HTML and Markdown pages are noindex, private, no-store, and never touch caches.default", async () => {
    const match = vi.spyOn(caches.default, "match");
    const put = vi.spyOn(caches.default, "put");
    for (const path of ["/", "/index.md", "/docs/connect", "/docs/connect.md"]) {
      const res = await call(company, path, await auth());
      expect(res.status, path).toBe(200);
      expect(res.headers.get("x-robots-tag"), path).toBe("noindex");
      expect(res.headers.get("cache-control"), path).toBe("private, no-store");
    }
    expect(match).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
  });
});

describe("public mode (default)", () => {
  it("/mcp stays open without any header", async () => {
    const res = await exports.default.fetch("http://x/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(res.status).toBe(200);
  });

  it("INSTANCE_MODE exactly 'public' is public", async () => {
    const res = await call(withVars({ INSTANCE_MODE: "public" }), "/health");
    expect(res.status).toBe(200);
    expect(res.headers.get("x-robots-tag")).toBeNull();
  });

  it.each(["Company ", "COMPANY", " company", "Public", "private"])(
    "any other INSTANCE_MODE (%j) answers 500 instance_misconfigured on every request (owner decision: a typo never fails open)",
    async (mode) => {
      for (const vars of [{ INSTANCE_MODE: mode }, { ...COMPANY, INSTANCE_MODE: mode }]) {
        const res = await call(withVars(vars), "/health", { headers: { "cf-access-jwt-assertion": await sign(main, {}) } });
        expect(res.status).toBe(500);
        expect(((await res.json()) as { error: { code: string } }).error.code).toBe("instance_misconfigured");
        expect(res.headers.get("cache-control")).toBe("private, no-store");
      }
    },
  );
});
