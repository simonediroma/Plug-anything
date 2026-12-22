import { base64UrlToBytes, bytesToBase64Url, hmacSign, hmacVerify } from "../lib/crypto";
import { AppError } from "../lib/errors";
import { enforceRateLimit } from "../lib/ratelimit";
import { refreshLogin } from "./store";

// `__Host-` cookies are Secure, Path=/ and host-only by construction.
const SESSION_COOKIE = "__Host-pa_session";
const STATE_COOKIE = "__Host-pa_oauth_state";
const SESSION_TTL_SECONDS = 7 * 24 * 3600;
const STATE_TTL_SECONDS = 600;
const CALLBACKS_PER_MINUTE = 30; // each callback makes two GitHub calls
const LOGIN_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

// CR-3: the account is its immutable numeric id; the login can be renamed and re-registered, so it is display only.
export type SessionUser = { id: number; login: string };
const isGithubId = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;
const isUser = (v: { id?: unknown; login?: unknown }): v is SessionUser => isGithubId(v.id) && typeof v.login === "string" && LOGIN_RE.test(v.login);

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

// Session cookie: base64url(JSON {id, login, exp}) "." HMAC-SHA256(SESSION_SECRET). Never holds a GitHub token.
async function sessionCookie(env: Env, user: SessionUser): Promise<string> {
  const claims = { id: user.id, login: user.login, exp: Date.now() + SESSION_TTL_SECONDS * 1000 };
  const payload = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(claims)));
  return setCookie(SESSION_COOKIE, `${payload}.${await hmacSign(env.SESSION_SECRET, payload)}`, SESSION_TTL_SECONDS);
}

// A signed cookie without a valid id (e.g. issued before CR-3) reads as signed out.
export async function sessionUser(request: Request, env: Env): Promise<SessionUser | null> {
  const [payload, sig, extra] = (readCookie(request, SESSION_COOKIE) ?? "").split(".");
  if (!payload || !sig || extra !== undefined || !(await hmacVerify(env.SESSION_SECRET, payload, sig))) return null;
  try {
    const { id, login, exp } = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payload))) as { id?: unknown; login?: unknown; exp?: unknown };
    const user = { id, login };
    if (isUser(user) && typeof exp === "number" && exp > Date.now()) return { id: user.id, login: user.login };
  } catch {
    // signed but malformed: treated as signed out
  }
  return null;
}

export async function requireUser(request: Request, env: Env): Promise<SessionUser> {
  const user = await sessionUser(request, env);
  if (!user) throw new AppError("unauthorized", "Sign in with GitHub at /auth/github first", 401);
  return user;
}

// CSRF defence in depth on top of SameSite=Lax: a state-changing request must show it comes from this origin, by Origin or,
// without one, by `Sec-Fetch-Site: same-origin` (PR #62 review: a POST with neither used to pass).
export function assertSameOrigin(request: Request, env: Env): void {
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  const same = origin !== null ? origin === new URL(env.APP_URL).origin && site !== "cross-site" : site === "same-origin";
  if (!same) throw new AppError("forbidden", "Cross-origin request refused", 403);
}

const callbackUrl = (env: Env) => `${env.APP_URL}/auth/github/callback`;

// No scope: the public profile (id, login) is all we need.
export function startHandler(_request: Request, env: Env): Response {
  const state = randomHex(32);
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", env.GITHUB_CLIENT_ID);
  url.searchParams.set("redirect_uri", callbackUrl(env));
  url.searchParams.set("state", state);
  url.searchParams.set("allow_signup", "false");
  return redirect(url.toString(), 302, [setCookie(STATE_COOKIE, state, STATE_TTL_SECONDS)]);
}

async function githubUser(env: Env, code: string): Promise<SessionUser> {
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
    const { id, login } = ((await userRes.json().catch(() => null)) ?? {}) as { id?: unknown; login?: unknown };
    const user = { id, login };
    if (!userRes.ok || !isUser(user)) throw failed;
    return { id: user.id, login: user.login };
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
  const user = await githubUser(env, code);
  await refreshLogin(env, user);
  return redirect("/contribute/keys", 302, [await sessionCookie(env, user), setCookie(STATE_COOKIE, "", 0)]);
}

export function logoutHandler(request: Request, env: Env): Response {
  assertSameOrigin(request, env);
  return redirect("/", 303, [setCookie(SESSION_COOKIE, "", 0)]);
}
