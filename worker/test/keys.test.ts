import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { routes } from "../src/keys/routes";
import { contributorCredential } from "../src/keys/store";
import { bytesToBase64Url, decryptSecret, encryptSecret, hmacSign } from "../src/lib/crypto";
import { handle } from "../src/lib/router";
import { spentThisMonth } from "../src/tests/budget";
import { handleTestJob, type TestJob } from "../src/tests/consumer";
import { fakeAiAndVectorize } from "./fakes";

const hex = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
const KEK = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
// Generated per run: never a real secret or key.
const testEnv = {
  ...env,
  KEY_ENCRYPTION_KEY: KEK,
  SESSION_SECRET: hex(32),
  GITHUB_CLIENT_ID: "test-client-id",
  GITHUB_CLIENT_SECRET: "test-client-secret",
} as Env;
const APP = new URL(env.APP_URL).origin;
const USER_KEY = `sk-ant-test-${hex(16)}`;

const call = (path: string, init: RequestInit = {}, e: Env = testEnv) => handle(new Request(APP + path, init), e, routes);

// NVIDIA's GET /v1/models answers 200 to any key, so its check is a 1-token completion (owner decision, M20).
const NVIDIA_CHECK_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
const KEY_CHECK_URLS = [
  "https://api.anthropic.com/v1/models",
  "https://api.openai.com/v1/models",
  "https://openrouter.ai/api/v1/key",
  "https://generativelanguage.googleapis.com/v1beta/models",
  NVIDIA_CHECK_URL,
];

type Fetched = { url: string; init: RequestInit | undefined };

// Fake GitHub OAuth + provider key checks; anything else fails the test.
function fakeFetch(opts: { login?: string; id?: unknown; keyStatus?: number } = {}) {
  const seen: Fetched[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    seen.push({ url, init });
    if (url === "https://github.com/login/oauth/access_token") return Response.json({ access_token: "gho_test", token_type: "bearer" });
    if (url === "https://api.github.com/user") return Response.json({ login: opts.login ?? "Octo-Cat", id: "id" in opts ? opts.id : 1 });
    if (KEY_CHECK_URLS.includes(url)) {
      return new Response(opts.keyStatus ? `{"error":"bad key ${USER_KEY}"}` : "{}", { status: opts.keyStatus ?? 200 });
    }
    throw new Error(`unexpected fetch ${url}`);
  });
  return seen;
}

function cookieOf(res: Response, name: string): string | undefined {
  return res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`));
}

async function signIn(login = "Octo-Cat", id = 1): Promise<string> {
  fakeFetch({ login, id });
  const start = await call("/auth/github");
  const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
  const stateCookie = cookieOf(start, "__Host-pa_oauth_state")!.split(";")[0]!;
  const res = await call(`/auth/github/callback?code=c0de&state=${state}`, { headers: { cookie: stateCookie } });
  expect(res.status).toBe(302);
  return cookieOf(res, "__Host-pa_session")!.split(";")[0]!;
}

const json = (body: unknown, cookie: string, extra: Record<string, string> = {}): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json", cookie, origin: APP, ...extra },
  body: JSON.stringify(body),
});

// Also clears the per-account key-check (10/min) and OAuth callback (30/min) rate limits, which every save and
// sign-in in this file counts against.
async function resetKeys() {
  await env.DB.prepare("DELETE FROM contributor_keys").run();
  for (const prefix of ["rl:keys:", "rl:oauth:"]) {
    const { keys } = await env.CACHE.list({ prefix });
    await Promise.all(keys.map((k) => env.CACHE.delete(k.name)));
  }
}

describe("crypto", () => {
  it("AES-GCM round-trips with a random IV per key, bound to its row", async () => {
    const a = await encryptSecret(KEK, USER_KEY, "1:anthropic");
    const b = await encryptSecret(KEK, USER_KEY, "1:anthropic");
    expect(a.iv.byteLength).toBe(12);
    expect(a.iv).not.toEqual(b.iv);
    expect(a.ciphertext).not.toEqual(b.ciphertext);
    expect(new TextDecoder().decode(a.ciphertext)).not.toContain(USER_KEY);
    expect(await decryptSecret(KEK, a.ciphertext, a.iv, "1:anthropic")).toBe(USER_KEY);
    await expect(decryptSecret(KEK, a.ciphertext, a.iv, "2:anthropic")).rejects.toThrow();
    await expect(decryptSecret(KEK, a.ciphertext, a.iv, "1:openai")).rejects.toThrow();
  });

  it("rejects a key-encryption key that is not 32 bytes", async () => {
    await expect(encryptSecret(btoa("short"), USER_KEY, "x")).rejects.toThrow();
  });
});

describe("Sign in with GitHub", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("redirects to GitHub with a state and no scope, keeping the state in a cookie", async () => {
    const res = await call("/auth/github");
    expect(res.status).toBe(302);
    const loc = new URL(res.headers.get("location")!);
    expect(loc.origin + loc.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(loc.searchParams.get("client_id")).toBe("test-client-id");
    expect(loc.searchParams.get("redirect_uri")).toBe(`${env.APP_URL}/auth/github/callback`);
    expect(loc.searchParams.get("state")).toMatch(/^[0-9a-f]{64}$/);
    expect(loc.searchParams.has("scope")).toBe(false);
    const cookie = cookieOf(res, "__Host-pa_oauth_state")!;
    expect(cookie).toContain(loc.searchParams.get("state")!);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).toMatch(/SameSite=Lax/);
  });

  it("refuses a callback whose state does not match the cookie (CSRF)", async () => {
    const seen = fakeFetch();
    const res = await call("/auth/github/callback?code=c&state=aaaa", { headers: { cookie: "__Host-pa_oauth_state=bbbb" } });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: "invalid_state" } });
    const none = await call("/auth/github/callback?code=c&state=aaaa");
    expect(none.status).toBe(400);
    expect(seen).toHaveLength(0);
  });

  it("creates a signed HttpOnly/Secure/SameSite=Lax session holding the login, not the GitHub token", async () => {
    fakeFetch();
    const start = await call("/auth/github");
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    const res = await call(`/auth/github/callback?code=c0de&state=${state}`, {
      headers: { cookie: cookieOf(start, "__Host-pa_oauth_state")!.split(";")[0]! },
    });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/contribute/keys");
    const session = cookieOf(res, "__Host-pa_session")!;
    expect(session).toMatch(/HttpOnly/);
    expect(session).toMatch(/Secure/);
    expect(session).toMatch(/SameSite=Lax/);
    expect(session).toMatch(/Path=\//);
    expect(session).not.toContain("gho_test");
    const exchange = vi.mocked(fetch).mock.calls[0]!;
    expect(JSON.parse(String(exchange[1]!.body))).toMatchObject({ client_id: "test-client-id", client_secret: "test-client-secret", code: "c0de" });
    const me = await call("/api/keys", { headers: { cookie: session.split(";")[0]! } });
    expect(me.status).toBe(200);
  });

  it.each([[undefined], [0], [-5], [1.5], ["1"], [null]])("refuses a GitHub user without a valid numeric id: %s", async (id) => {
    fakeFetch({ id });
    const start = await call("/auth/github");
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    const res = await call(`/auth/github/callback?code=c&state=${state}`, { headers: { cookie: cookieOf(start, "__Host-pa_oauth_state")!.split(";")[0]! } });
    expect(res.status).toBe(502);
    expect(cookieOf(res, "__Host-pa_session")).toBeUndefined();
  });

  it("refuses a GitHub login that is not a valid login", async () => {
    fakeFetch({ login: "<b>x</b>" });
    const start = await call("/auth/github");
    const state = new URL(start.headers.get("location")!).searchParams.get("state")!;
    const res = await call(`/auth/github/callback?code=c&state=${state}`, { headers: { cookie: cookieOf(start, "__Host-pa_oauth_state")!.split(";")[0]! } });
    expect(res.status).toBe(502);
    expect(cookieOf(res, "__Host-pa_session")).toBeUndefined();
  });

  it("logout clears the session cookie", async () => {
    const res = await call("/auth/logout", { method: "POST", headers: { origin: APP } });
    expect(res.status).toBe(303);
    expect(cookieOf(res, "__Host-pa_session")).toMatch(/Max-Age=0/);
  });
});

describe("/api/keys", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await resetKeys();
  });

  it("answers 401 without a valid session", async () => {
    expect((await call("/api/keys")).status).toBe(401);
    const cookie = await signIn();
    const [payload, sig] = cookie.split("=")[1]!.split(".");
    const forged = btoa(JSON.stringify({ login: "mallory", exp: Date.now() + 1e6 })).replace(/=+$/, "");
    expect((await call("/api/keys", { headers: { cookie: `__Host-pa_session=${forged}.${sig}` } })).status).toBe(401);
    expect((await call("/api/keys", { headers: { cookie: `__Host-pa_session=${payload}.AAAA` } })).status).toBe(401);
    // Correctly signed but without a valid id (e.g. a pre-CR-3 login-only cookie): signed out.
    for (const claims of [{ login: "Octo-Cat" }, { login: "Octo-Cat", id: "1" }, { login: "Octo-Cat", id: 0 }]) {
      const p = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ ...claims, exp: Date.now() + 1e6 })));
      const signed = `__Host-pa_session=${p}.${await hmacSign(testEnv.SESSION_SECRET, p)}`;
      expect((await call("/api/keys", { headers: { cookie: signed } })).status).toBe(401);
    }
    const other = { ...testEnv, SESSION_SECRET: hex(32) } as Env;
    expect((await call("/api/keys", { headers: { cookie } }, other)).status).toBe(401);
    expect((await call("/api/keys", json({ provider: "anthropic", key: USER_KEY }, ""))).status).toBe(401);
    expect((await call("/api/keys/anthropic", { method: "DELETE", headers: { origin: APP } })).status).toBe(401);
  });

  it("stores the key AES-GCM encrypted and never returns it", async () => {
    const cookie = await signIn();
    const res = await call("/api/keys", json({ provider: "anthropic", key: USER_KEY }, cookie));
    expect(res.status).toBe(201);
    const text = await res.text();
    expect(text).not.toContain(USER_KEY);
    expect(JSON.parse(text)).toEqual({ provider: "anthropic", last4: USER_KEY.slice(-4), createdAt: expect.any(String) });

    const row = (await env.DB.prepare("SELECT * FROM contributor_keys").first<Record<string, unknown>>())!;
    expect(row).toMatchObject({ github_id: 1, github_login: "Octo-Cat", provider: "anthropic", last4: USER_KEY.slice(-4), model: null });
    const ciphertext = new Uint8Array(row.ciphertext as ArrayBuffer);
    const iv = new Uint8Array(row.iv as ArrayBuffer);
    expect(iv.byteLength).toBe(12);
    expect(new TextDecoder().decode(ciphertext)).not.toContain(USER_KEY);
    expect(await decryptSecret(KEK, ciphertext, iv, "1:anthropic")).toBe(USER_KEY);

    const list = await call("/api/keys", { headers: { cookie } });
    const listText = await list.text();
    expect(listText).not.toContain(USER_KEY);
    expect(JSON.parse(listText)).toEqual({ keys: [{ provider: "anthropic", last4: USER_KEY.slice(-4), createdAt: expect.any(String) }] });

    // Another contributor sees only their own keys.
    const other = await signIn("someone-else", 2);
    expect(await (await call("/api/keys", { headers: { cookie: other } })).json()).toEqual({ keys: [] });
  });

  it("keys follow the GitHub id across a rename, not the login (CR-3)", async () => {
    const cookie = await signIn("Octo-Cat", 1);
    expect((await call("/api/keys", json({ provider: "anthropic", key: USER_KEY }, cookie))).status).toBe(201);

    // The owner renames their account: same id, new login. Signing in refreshes the display login.
    const renamed = await signIn("octo-renamed", 1);
    expect((await (await call("/api/keys", { headers: { cookie: renamed } })).json()) as unknown).toMatchObject({ keys: [{ provider: "anthropic" }] });
    expect(await env.DB.prepare("SELECT github_login FROM contributor_keys WHERE github_id = 1").first("github_login")).toBe("octo-renamed");

    // Someone else registers the freed login: different id, sees and deletes nothing.
    const squatter = await signIn("Octo-Cat", 2);
    expect(await (await call("/api/keys", { headers: { cookie: squatter } })).json()).toEqual({ keys: [] });
    expect((await call("/api/keys/anthropic", { method: "DELETE", headers: { cookie: squatter, origin: APP } })).status).toBe(404);
    expect(await env.DB.prepare("SELECT count(*) AS n FROM contributor_keys").first("n")).toBe(1);
  });

  it("a ciphertext stored under one id does not decrypt under another id (AAD)", async () => {
    const cookie = await signIn("Octo-Cat", 1);
    expect((await call("/api/keys", json({ provider: "anthropic", key: USER_KEY }, cookie))).status).toBe(201);
    expect(await contributorCredential(testEnv, 1)).toMatchObject({ provider: "anthropic", apiKey: USER_KEY });
    // Copy the encrypted row to account 2 (e.g. a tampered DB): it must not decrypt there.
    await env.DB.prepare(
      `INSERT INTO contributor_keys (github_id, github_login, provider, ciphertext, iv, model, last4, created_at)
       SELECT 2, 'mallory', provider, ciphertext, iv, model, last4, created_at FROM contributor_keys WHERE github_id = 1`,
    ).run();
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await contributorCredential(testEnv, 2)).toBeNull();
    expect(logged).toHaveBeenCalledOnce();
    expect(JSON.stringify(logged.mock.calls)).not.toContain(USER_KEY);
  });

  it("validates the key with one provider call before saving", async () => {
    const cookie = await signIn();
    const seen = fakeFetch({ keyStatus: 401 });
    const res = await call("/api/keys", json({ provider: "openai", key: USER_KEY, model: "gpt-5-mini" }, cookie));
    expect(res.status).toBe(400);
    const text = await res.text();
    expect(text).not.toContain(USER_KEY);
    expect(JSON.parse(text)).toMatchObject({ error: { code: "key_rejected" } });
    expect(seen.map((s) => s.url)).toEqual(["https://api.openai.com/v1/models"]);
    expect(new Headers(seen[0]!.init!.headers).get("authorization")).toBe(`Bearer ${USER_KEY}`);
    expect(await env.DB.prepare("SELECT count(*) AS n FROM contributor_keys").first("n")).toBe(0);
  });

  it("rejects unknown providers, malformed keys, unsupported models and cross-origin writes", async () => {
    const cookie = await signIn();
    const seen = fakeFetch();
    const bad = async (body: unknown, code: string, status = 400, extra?: Record<string, string>) => {
      const res = await call("/api/keys", json(body, cookie, extra));
      expect(res.status).toBe(status);
      expect(await res.json()).toMatchObject({ error: { code } });
    };
    await bad({ provider: "mistral", key: USER_KEY }, "unknown_provider");
    await bad({ provider: "google", key: USER_KEY }, "unsupported_model"); // no default model on Google
    await bad({ provider: "nvidia", key: USER_KEY }, "unsupported_model"); // nor on NVIDIA
    await bad({ provider: "google", key: USER_KEY, model: "gpt-5-mini" }, "unsupported_model");
    await bad({ provider: "anthropic", key: "sk\nx-injected: 1" }, "invalid_key");
    await bad({ provider: "anthropic" }, "invalid_key");
    await bad({ provider: "anthropic", key: USER_KEY, model: "gpt-5-mini" }, "unsupported_model");
    await bad({ provider: "openai", key: USER_KEY }, "unsupported_model"); // no default model on OpenAI
    await bad({ provider: "anthropic", key: USER_KEY }, "forbidden", 403, { origin: "https://evil.example" });
    expect(seen).toHaveLength(0);
  });

  it("refuses writes without Origin unless Sec-Fetch-Site is same-origin (PR #62 review)", async () => {
    const cookie = await signIn();
    fakeFetch();
    const post = (extra: Record<string, string>) =>
      call("/api/keys", { method: "POST", headers: { "content-type": "application/json", cookie, ...extra }, body: JSON.stringify({ provider: "openrouter", key: USER_KEY }) });
    expect((await post({})).status).toBe(403);
    expect((await post({ "sec-fetch-site": "same-site" })).status).toBe(403);
    expect((await post({ "sec-fetch-site": "same-origin" })).status).toBe(201);
    expect((await call("/api/keys/openrouter", { method: "DELETE", headers: { cookie } })).status).toBe(403);
    const form = (path: string, body: string) => call(path, { method: "POST", headers: { cookie }, body });
    expect((await form("/contribute/keys", `provider=openrouter&key=${USER_KEY}`)).status).toBe(403);
    expect((await form("/contribute/keys/delete", "provider=openrouter")).status).toBe(403);
    expect((await call("/auth/logout", { method: "POST" })).status).toBe(403);
  });

  it("saves a Google key after one GET /v1beta/models, key in the header; bound to id:google", async () => {
    const cookie = await signIn();
    const seen = fakeFetch();
    const res = await call("/api/keys", json({ provider: "google", key: USER_KEY, model: "gemini-3.5-flash-lite" }, cookie));
    expect(res.status).toBe(201);
    expect(await res.text()).not.toContain(USER_KEY);
    expect(seen.map((s) => s.url)).toEqual(["https://generativelanguage.googleapis.com/v1beta/models"]);
    expect(seen[0]!.url).not.toContain(USER_KEY);
    expect(new Headers(seen[0]!.init!.headers).get("x-goog-api-key")).toBe(USER_KEY);
    const row = (await env.DB.prepare("SELECT * FROM contributor_keys").first<Record<string, unknown>>())!;
    expect(row).toMatchObject({ provider: "google", model: "gemini-3.5-flash-lite" });
    const plain = await decryptSecret(KEK, new Uint8Array(row.ciphertext as ArrayBuffer), new Uint8Array(row.iv as ArrayBuffer), "1:google");
    expect(plain).toBe(USER_KEY);
  });

  it("an invalid Google or NVIDIA key is a 400 that never echoes the provider body", async () => {
    const cookie = await signIn();
    for (const [provider, model, status] of [
      ["google", "gemini-3.5-flash-lite", 401],
      ["nvidia", "qwen/qwen4-35b-a3b", 401],
    ] as const) {
      fakeFetch({ keyStatus: status });
      const res = await call("/api/keys", json({ provider, key: USER_KEY, model }, cookie));
      expect(res.status).toBe(400);
      const text = await res.text();
      expect(text).not.toContain(USER_KEY);
      expect(text).not.toContain("bad key");
      expect(JSON.parse(text)).toMatchObject({ error: { code: "key_rejected" } });
    }
    expect(await env.DB.prepare("SELECT count(*) AS n FROM contributor_keys").first("n")).toBe(0);
  });

  it("NVIDIA 404/402/400 and a Google 400 that is not API_KEY_INVALID get their own 400s, not 'retry later'", async () => {
    const cookie = await signIn();
    const cases = [
      ["nvidia", "z-ai/glm-5.3-flash", 404, "model_unavailable"],
      ["nvidia", "z-ai/glm-5.3-flash", 402, "payment_required"],
      ["nvidia", "z-ai/glm-5.3-flash", 400, "check_failed"],
      ["google", "gemini-3.5-flash-lite", 400, "key_unusable"], // fakeFetch's 400 body has no API_KEY_INVALID reason
    ] as const;
    for (const [provider, model, status, code] of cases) {
      const seen = fakeFetch({ keyStatus: status });
      const res = await call("/api/keys", json({ provider, key: USER_KEY, model }, cookie));
      expect(res.status, code).toBe(400);
      const text = await res.text();
      expect(text).not.toContain(USER_KEY);
      expect(text).not.toContain("bad key");
      expect(JSON.parse(text)).toMatchObject({ error: { code } });
      if (provider === "nvidia") expect(JSON.parse(String(seen.at(-1)!.init!.body)).model).toBe(model);
    }
    expect(await env.DB.prepare("SELECT count(*) AS n FROM contributor_keys").first("n")).toBe(0);
  });

  it("an NVIDIA check answering 429 or 5xx is a temporary 502: the key is not saved and not rejected", async () => {
    const cookie = await signIn();
    for (const status of [429, 503]) {
      fakeFetch({ keyStatus: status });
      const res = await call("/api/keys", json({ provider: "nvidia", key: USER_KEY, model: "qwen/qwen4-35b-a3b" }, cookie));
      expect(res.status).toBe(502);
      const text = await res.text();
      expect(text).not.toContain(USER_KEY);
      expect(JSON.parse(text)).toMatchObject({ error: { code: "provider_unavailable" } });
    }
    expect(await env.DB.prepare("SELECT count(*) AS n FROM contributor_keys").first("n")).toBe(0);
  });

  it("BYOK preference: anthropic → openrouter → openai → google → nvidia", async () => {
    const cookie = await signIn();
    fakeFetch();
    const save = async (provider: string, model?: string) =>
      expect((await call("/api/keys", json({ provider, key: USER_KEY, ...(model ? { model } : {}) }, cookie))).status).toBe(201);
    const del = (provider: string) => call(`/api/keys/${provider}`, { method: "DELETE", headers: { cookie, origin: APP } });
    await save("nvidia", "z-ai/glm-5.3-flash");
    await save("google", "gemini-3.1-flash-lite");
    await save("openai", "gpt-5-mini");
    await save("openrouter");
    await save("anthropic");
    for (const [provider, model] of [
      ["anthropic", "claude-haiku-5-5"],
      ["openrouter", "anthropic/claude-haiku-5-5"],
      ["openai", "gpt-5-mini"],
      ["google", "gemini-3.1-flash-lite"],
      ["nvidia", "z-ai/glm-5.3-flash"],
    ]) {
      expect(await contributorCredential(testEnv, 1)).toMatchObject({ provider, model, apiKey: USER_KEY });
      expect((await del(provider!)).status).toBe(204);
    }
    expect(await contributorCredential(testEnv, 1)).toBeNull();
  });

  it("deletes a key: 204, then 404", async () => {
    const cookie = await signIn();
    expect((await call("/api/keys", json({ provider: "openrouter", key: USER_KEY }, cookie))).status).toBe(201);
    const del = () => call("/api/keys/openrouter", { method: "DELETE", headers: { cookie, origin: APP } });
    expect((await del()).status).toBe(204);
    expect(await env.DB.prepare("SELECT count(*) AS n FROM contributor_keys").first("n")).toBe(0);
    const again = await del();
    expect(again.status).toBe(404);
    expect(await again.json()).toMatchObject({ error: { code: "not_found" } });
    expect((await call("/api/keys/mistral", { method: "DELETE", headers: { cookie, origin: APP } })).status).toBe(400);
  });
});

describe("/contribute/keys page", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await resetKeys();
  });

  it("offers Sign in with GitHub when signed out", async () => {
    const res = await call("/contribute/keys");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const page = await res.text();
    expect(page).toContain('href="/auth/github"');
    expect(page).toContain("noindex");
  });

  it("lists keys (last 4 only) and saves/deletes through forms", async () => {
    const cookie = await signIn();
    fakeFetch();
    const form = (path: string, fields: Record<string, string>) =>
      call(path, { method: "POST", headers: { cookie, origin: APP }, body: new URLSearchParams(fields) });
    const saved = await form("/contribute/keys", { provider: "anthropic", key: USER_KEY, model: "" });
    expect(saved.status).toBe(303);
    const page = await (await call("/contribute/keys", { headers: { cookie } })).text();
    expect(page).not.toContain(USER_KEY);
    expect(page).toContain(USER_KEY.slice(-4));
    expect(page).toContain("Octo-Cat");
    for (const p of ["anthropic", "openai", "openrouter", "google", "nvidia"]) expect(page).toContain(`<option value="${p}">`);
    expect(page).toContain("gemini-3.5-flash-lite");

    const rejected = await form("/contribute/keys", { provider: "nope", key: USER_KEY });
    expect(rejected.headers.get("location")).toBe("/contribute/keys?error=unknown_provider");

    expect((await form("/contribute/keys/delete", { provider: "anthropic" })).status).toBe(303);
    expect(await env.DB.prepare("SELECT count(*) AS n FROM contributor_keys").first("n")).toBe(0);
  });
});

// --- Measured tests with a contributor key (M7 consumer) ---

const SKILL_MD = "---\nname: boil-an-egg\ndescription: Boil an egg.\nlicense: MIT\n---\n\n# Boil\nUse water.\n";
const SKILL_ID = "cooking/boil-an-egg";

function b64(s: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(s)));
}

async function ingest(onBehalfOf: string, onBehalfOfId?: number): Promise<TestJob> {
  const res = await exports.default.fetch("http://x/admin/ingest", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer test-token" },
    body: JSON.stringify({
      id: SKILL_ID,
      files: [{ path: "SKILL.md", contentBase64: b64(SKILL_MD) }],
      provenance: { onBehalfOf, sources: [] },
      ...(onBehalfOfId === undefined ? {} : { onBehalfOfId }),
    }),
  });
  expect(res.status).toBe(200);
  return jobsSent().find((j) => j.model === "anthropic:claude-haiku-5-5")!;
}

// Ingest queues one job per reference model (CR-7); the first model's job is the one a contributor key can take.
const jobsSent = () => vi.mocked(env.TEST_JOBS.send).mock.calls.map((c) => c[0] as TestJob).slice(-2);

// Fake LLM providers: plan → 3 tasks, every judge passes every assertion.
function fakeLlm() {
  const calls: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init!.body)) as { messages: { role: string; content: string }[]; system?: string };
    calls.push({ url, headers: new Headers(init!.headers), body });
    const all = JSON.stringify(body);
    let text = "an answer";
    if (all.includes("in the area below")) text = JSON.stringify({ tasks: [1, 2, 3].map((n) => ({ prompt: `Task ${n}`, assertions: ["a"] })) });
    else if (all.includes("strict reviewer")) text = JSON.stringify({ results: [1, 2, 3].map(() => ({ verbatim: false, checkable: true })) });
    else if (all.includes("test plan")) text = JSON.stringify({ tasks: [1, 2, 3].map((n) => ({ prompt: `Task ${n}`, assertions: ["a"] })) });
    else if (all.includes("follows an agent skill")) text = JSON.stringify({ steps: [{ step: "s", followed: true }] });
    else if (all.includes("grader")) text = JSON.stringify({ results: [{ passed: true }] });
    if (url === "https://api.anthropic.com/v1/messages") {
      return Response.json({ content: [{ type: "text", text }], stop_reason: "end_turn", usage: { input_tokens: 1000, output_tokens: 200 } });
    }
    if (url.startsWith("https://generativelanguage.googleapis.com/v1beta/models/")) {
      return Response.json({
        candidates: [{ content: { role: "model", parts: [{ text }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 200 },
      });
    }
    if (
      url === "https://api.openai.com/v1/chat/completions" ||
      url === "https://openrouter.ai/api/v1/chat/completions" ||
      url === "https://integrate.api.nvidia.com/v1/chat/completions"
    ) {
      return Response.json({
        choices: [{ message: { role: "assistant", content: text }, finish_reason: "stop" }],
        usage: { prompt_tokens: 1000, completion_tokens: 200 },
      });
    }
    throw new Error(`unexpected fetch ${url}`);
  });
  return calls;
}

const msgFor = (job: TestJob) => ({ body: job, attempts: 1, ack: vi.fn(), retry: vi.fn() });
const runRow = (id: string) => env.DB.prepare("SELECT * FROM test_runs WHERE id = ?").bind(id).first<Record<string, unknown>>();

describe("measured tests on a contributor key", () => {
  beforeEach(async () => {
    fakeAiAndVectorize();
    vi.spyOn(env.VECTORIZE, "getByIds").mockResolvedValue([] as never);
    await resetKeys();
    await env.DB.batch(
      ["skill_scores", "test_runs", "skill_files", "skill_versions", "skills"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
    );
  });

  async function saveKey(login: string, provider: string, model?: string, id = 1) {
    const cookie = await signIn(login, id);
    expect((await call("/api/keys", json({ provider, key: USER_KEY, ...(model ? { model } : {}) }, cookie))).status).toBe(201);
    return cookie;
  }

  it("uses the key of the on_behalf_of_id account with key_mode='byok', outside the monthly cap", async () => {
    await saveKey("Octo-Cat", "anthropic");
    const job = await ingest("octo-renamed", 1); // looked up by id: the login on the skill does not matter
    expect(JSON.stringify(job)).not.toContain(USER_KEY); // the queue never carries the key
    const calls = fakeLlm();
    const noBudget = { ...testEnv, TEST_MONTHLY_CAP_USD: "0" } as unknown as Env;
    const msg = msgFor(job);
    await handleTestJob(noBudget, msg);

    expect(msg.ack).toHaveBeenCalled();
    expect(calls).toHaveLength(17); // independent tasks + verifier + 3 × (2 runs, 2 judges, 1 skill use)
    for (const c of calls) expect(c.headers.get("x-api-key")).toBe(USER_KEY);
    const r = (await runRow(job.runId))!;
    expect(r).toMatchObject({ status: "done", key_mode: "byok", model: "anthropic:claude-haiku-5-5", score_with: 100 });
    expect(r.cost_usd).toBeGreaterThan(0);
    expect(await spentThisMonth(testEnv, new Date())).toBe(0);
  });

  it("runs on the contributor's provider and model (OpenAI)", async () => {
    await saveKey("octo-cat", "openai", "gpt-5-mini");
    const job = await ingest("octo-cat", 1);
    const calls = fakeLlm();
    await handleTestJob(testEnv, msgFor(job));
    expect(new Set(calls.map((c) => c.url))).toEqual(new Set(["https://api.openai.com/v1/chat/completions"]));
    expect(calls[0]!.headers.get("authorization")).toBe(`Bearer ${USER_KEY}`);
    expect(calls[0]!.body.model).toBe("gpt-5-mini");
    expect(await runRow(job.runId)).toMatchObject({ status: "done", key_mode: "byok", model: "openai:gpt-5-mini" });
    // Recorded under the model it actually used (CR-7, §9).
    const scores = await env.DB.prepare("SELECT model FROM skill_scores WHERE skill_id = ?").bind(SKILL_ID).all<{ model: string }>();
    expect(scores.results).toEqual([{ model: "openai:gpt-5-mini" }]);
  });

  it.each([
    ["google", "gemini-3.5-flash-lite", "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent", "x-goog-api-key", USER_KEY],
    ["nvidia", "qwen/qwen4-35b-a3b", "https://integrate.api.nvidia.com/v1/chat/completions", "authorization", `Bearer ${USER_KEY}`],
  ])("runs on a contributor's %s key, recorded under its own model (M20)", async (provider, model, url, header, value) => {
    await saveKey("octo-cat", provider, model);
    const job = await ingest("octo-cat", 1);
    const calls = fakeLlm();
    await handleTestJob(testEnv, msgFor(job));
    expect(new Set(calls.map((c) => c.url))).toEqual(new Set([url]));
    for (const c of calls) expect(c.headers.get(header)).toBe(value);
    expect(await runRow(job.runId)).toMatchObject({ status: "done", key_mode: "byok", model: `${provider}:${model}` });
    const scores = await env.DB.prepare("SELECT model FROM skill_scores WHERE skill_id = ?").bind(SKILL_ID).all<{ model: string }>();
    expect(scores.results).toEqual([{ model: `${provider}:${model}` }]);
  });

  it("with a contributor key, the other reference models' jobs are not run: we pay for the set only without a key", async () => {
    await saveKey("octo-cat", "anthropic");
    await ingest("octo-cat", 1);
    const other = jobsSent().find((j) => j.model === "openai:gpt-5-mini")!;
    const calls = fakeLlm();
    await handleTestJob(testEnv, msgFor(other));
    expect(calls).toHaveLength(0);
    expect(await runRow(other.runId)).toMatchObject({ status: "failed", reason: "skipped: the contributor's key runs on its own model only", cost_usd: 0 });
  });

  it("a retried run keeps the key mode it started with, so project spend stays under the cap", async () => {
    const job = await ingest("octo-cat", 1);
    // First attempt on the project key spent money, then failed with a retryable error.
    await env.DB.prepare("UPDATE test_runs SET key_mode = 'project', cost_usd = 0.01, status = 'queued' WHERE id = ?").bind(job.runId).run();
    await saveKey("octo-cat", "anthropic"); // key added before the retry
    const calls = fakeLlm();
    await handleTestJob(testEnv, msgFor(job));
    for (const c of calls) expect(c.headers.get("x-api-key")).toBe("sk-test-not-a-real-key");
    expect(await runRow(job.runId)).toMatchObject({ status: "done", key_mode: "project" });
  });

  it("a skill without an account id runs on the project key, even if its login has a key", async () => {
    await saveKey("octo-cat", "anthropic");
    await saveKey("octo-cat", "anthropic", undefined, 2); // the login's new holder: must not pay for, or be paid by, old skills
    const job = await ingest("octo-cat"); // ingested without an id (pre-CR-3)
    const calls = fakeLlm();
    await handleTestJob(testEnv, msgFor(job));
    for (const c of calls) expect(c.headers.get("x-api-key")).toBe("sk-test-not-a-real-key");
    expect(await runRow(job.runId)).toMatchObject({ status: "done", key_mode: "project" });
  });

  it("after the key is deleted, runs fall back to the project key within the cap", async () => {
    const cookie = await saveKey("octo-cat", "anthropic");
    expect((await call("/api/keys/anthropic", { method: "DELETE", headers: { cookie, origin: APP } })).status).toBe(204);
    const job = await ingest("octo-cat", 1);
    const calls = fakeLlm();
    await handleTestJob(testEnv, msgFor(job));
    for (const c of calls) expect(c.headers.get("x-api-key")).toBe("sk-test-not-a-real-key");
    expect(await runRow(job.runId)).toMatchObject({ status: "done", key_mode: "project" });
    expect(await spentThisMonth(testEnv, new Date())).toBeGreaterThan(0);

    // With the key gone the cap applies again.
    await env.DB.batch([env.DB.prepare("DELETE FROM skill_scores"), env.DB.prepare("DELETE FROM test_runs")]);
    const capped = { ...testEnv, TEST_MONTHLY_CAP_USD: "0" } as unknown as Env;
    const job2 = { ...job, runId: crypto.randomUUID() };
    await handleTestJob(capped, msgFor(job2));
    expect(calls).toHaveLength(17); // no new calls
    expect(await runRow(job2.runId)).toMatchObject({ status: "failed", key_mode: "project" });
  });
});
