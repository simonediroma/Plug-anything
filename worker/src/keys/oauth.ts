import { base64UrlToBytes, bytesToBase64Url, hmacSign, hmacVerify } from "../lib/crypto";
import { AppError } from "../lib/errors";
import { enforceRateLimit } from "../lib/ratelimit";

// `__Host-` cookies are Secure, Path=/ and host-only by construction.
const SESSION_COOKIE = "__Host-pa_session";
const STATE_COOKIE = "__Host-pa_oauth_state";
const SESSION_TTL_SECONDS = 7 * 24 * 3600;
const STATE_TTL_SECONDS = 600;
const CALLBACKS_PER_MINUTE = 30; // each callback makes two GitHub calls
const LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

function setCookie(name: string, value: string, maxAge: number): string {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

function readCookie(request: Request, name: string): string | null {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

function redirect(location: string, status: number, cookies: string[] = []): Response {
  const headers = new Headers({ location, "cache-control": "no-store" });
  for (const c of cookies) headers.append("set-cookie", c);
  return new Response(null, { status, headers });
}

const randomHex = (bytes: number) => [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");

function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Session cookie: base64url(JSON {login, exp}) "." HMAC-SHA256(SESSION_SECRET). Holds the login only, never a GitHub token.
async function sessionCookie(env: Env, login: string): Promise<string> {
  const payload = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ login, exp: Date.now() + SESSION_TTL_SECONDS * 1000 })));
  return setCookie(SESSION_COOKIE, `${payload}.${await hmacSign(env.SESSION_SECRET, payload)}`, SESSION_TTL_SECONDS);
}

export async function sessionLogin(request: Request, env: Env): Promise<string | null> {
  const [payload, sig, extra] = (readCookie(request, SESSION_COOKIE) ?? "").split(".");
  if (!payload || !sig || extra !== undefined || !(await hmacVerify(env.SESSION_SECRET, payload, sig))) return null;
  try {
    const { login, exp } = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payload))) as { login?: unknown; exp?: unknown };
    if (typeof login === "string" && LOGIN_RE.test(login) && typeof exp === "number" && exp > Date.now()) return login;
  } catch {
    // signed but malformed: treated as signed out
  }
  return null;
}

export async function requireLogin(request: Request, env: Env): Promise<string> {
  const login = await sessionLogin(request, env);
  if (!login) throw new AppError("unauthorized", "Sign in with GitHub at /auth/github first", 401);
  return login;
}

// CSRF defence in depth on top of SameSite=Lax: state-changing requests from another origin are refused.
export function assertSameOrigin(request: Request, env: Env): void {
  const origin = request.headers.get("origin");
  if ((origin !== null && origin !== new URL(env.APP_URL).origin) || request.headers.get("sec-fetch-site") === "cross-site") {
    throw new AppError("forbidden", "Cross-origin request refused", 403);
  }
}

const callbackUrl = (env: Env) => `${env.APP_URL}/auth/github/callback`;

// No scope: the public profile (login) is all we need.
export function startHandler(_request: Request, env: Env): Response {
  const state = randomHex(32);
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", env.GITHUB_CLIENT_ID);
  url.searchParams.set("redirect_uri", callbackUrl(env));
  url.searchParams.set("state", state);
  url.searchParams.set("allow_signup", "false");
  return redirect(url.toString(), 302, [setCookie(STATE_COOKIE, state, STATE_TTL_SECONDS)]);
}

async function githubLogin(env: Env, code: string): Promise<string> {
  const failed = new AppError("github_error", "GitHub sign-in failed, try again", 502);
  try {
    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code, redirect_uri: callbackUrl(env) }),
    });
    const token = ((await tokenRes.json().catch(() => null)) as { access_token?: unknown } | null)?.access_token;
    if (!tokenRes.ok || typeof token !== "string") throw failed;
    const userRes = await fetch("https://api.github.com/user", {
      headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "plug-anything" },
    });
    const login = ((await userRes.json().catch(() => null)) as { login?: unknown } | null)?.login;
    if (!userRes.ok || typeof login !== "string" || !LOGIN_RE.test(login)) throw failed;
    return login;
  } catch {
    throw failed;
  }
}

export async function callbackHandler(request: Request, env: Env): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const state = params.get("state") ?? "";
  const expected = readCookie(request, STATE_COOKIE) ?? "";
  if (!expected || !sameString(state, expected)) throw new AppError("invalid_state", "Sign-in expired or was not started here, try again", 400);
  const code = params.get("code");
  if (!code) throw new AppError("invalid_request", "Missing code", 400);
  await enforceRateLimit(env.CACHE, `oauth:${request.headers.get("cf-connecting-ip") ?? "unknown"}`, CALLBACKS_PER_MINUTE);
  const login = await githubLogin(env, code);
  return redirect("/contribute/keys", 302, [await sessionCookie(env, login), setCookie(STATE_COOKIE, "", 0)]);
}

export function logoutHandler(request: Request, env: Env): Response {
  assertSameOrigin(request, env);
  return redirect("/", 303, [setCookie(SESSION_COOKIE, "", 0)]);
}
