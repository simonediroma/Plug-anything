import { verifyAgentToken } from "../agents/store";
import { requireIngestToken } from "../catalog/admin";
import { AppError } from "./errors";

// Company instance mode (M22, CR-9): every request needs a Cloudflare Access JWT (`Cf-Access-Jwt-Assertion`).
// Public mode (unset or exactly "public") changes nothing. Any other value than "company" is a misconfiguration that
// answers 500 on every request (owner decision, PR #59 review): a typo must never fail open.
export type InstanceEnv = Env & { INSTANCE_MODE?: string; ACCESS_TEAM_DOMAIN?: string; ACCESS_AUD?: string };
// From verified claims only; handlers get it for M23 logging. A request authenticated by an agent token (M23) carries
// `agentTokenId` (sub "agent:<id>", serviceToken true): it is never a person.
export type AccessIdentity = { sub: string; email?: string; serviceToken: boolean; agentTokenId?: string };

// The MCP routes, whose calls index.ts logs.
export const MCP_PATH = /^\/(mcp|s\/.+\/mcp)$/;
// The routes an agent token opens (M23, owner rule in PR #62's review): MCP, registry, well-known skills, exports.
export const AGENT_PATH =
  /^\/(mcp|s\/.+\/(mcp|server\.json)|v0(\.1)?\/servers(\/.+)?|\.well-known\/agent-skills\/.+|skills\/.+\/export\/[^/]+)$/;
const FAILS_PER_MINUTE = 30; // failed agent-token attempts per IP
const INGEST_PATHS = new Set(["/admin/ingest", "/admin/retest"]); // POST only, service token + INGEST_TOKEN

const CERTS_TTL_S = 3600; // KV keeps the team's keys at most 1 h
const ATTEMPT_TTL_S = 60; // at most one certs fetch a minute, failed or not (key rotation, random kids)
const LEEWAY_S = 60; // clock skew allowed on exp and nbf
const HOST_RE = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

export type InstanceMode = "public" | "company" | "invalid";
export function instanceMode(env: Env): InstanceMode {
  const mode = (env as InstanceEnv).INSTANCE_MODE;
  if (mode === undefined || mode === "" || mode === "public") return "public";
  return mode === "company" ? "company" : "invalid";
}
export const isCompany = (env: Env): boolean => instanceMode(env) === "company";

// "acme.cloudflareaccess.com" or "https://acme.cloudflareaccess.com"; anything else (http, a path) is a misconfiguration.
function teamHost(env: InstanceEnv): string | null {
  const host = (env.ACCESS_TEAM_DOMAIN ?? "").trim().replace(/^https:\/\//, "").replace(/\/$/, "");
  return HOST_RE.test(host) ? host.toLowerCase() : null;
}

const unauthorized = () => new AppError("unauthorized", "A valid Cloudflare Access token is required", 401);

function b64urlBytes(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

type Certs = { keys: (JsonWebKey & { kid?: string })[] };

// Never throws: a failed fetch, bad JSON or a KV error is null, and the caller fails closed.
async function fetchCerts(env: Env, host: string): Promise<Certs | null> {
  try {
    const res = await fetch(`https://${host}/cdn-cgi/access/certs`);
    if (!res.ok) return null;
    const body = (await res.json().catch(() => null)) as { keys?: unknown } | null;
    if (!body || !Array.isArray(body.keys)) return null;
    const certs = { keys: body.keys.filter((k): k is Certs["keys"][number] => !!k && typeof k === "object") };
    await env.CACHE.put(`access:certs:${host}`, JSON.stringify(certs), { expirationTtl: CERTS_TTL_S }).catch(() => {});
    return certs;
  } catch {
    return null;
  }
}

// Cached keys; on a missing entry or an unknown kid, one fetch a minute at most, recorded before it runs.
async function publicKey(env: Env, host: string, kid: string): Promise<JsonWebKey | null> {
  let certs = await env.CACHE.get<Certs>(`access:certs:${host}`, "json");
  const find = (c: Certs | null) => c?.keys.find((k) => k.kid === kid && k.kty === "RSA") ?? null;
  if (find(certs)) return find(certs);
  const attempt = `access:certs-attempt:${host}`;
  if (await env.CACHE.get(attempt)) return null;
  await env.CACHE.put(attempt, "1", { expirationTtl: ATTEMPT_TTL_S }).catch(() => {});
  certs = await fetchCerts(env, host);
  return find(certs);
}

// RS256 signature against the team's keys, then aud, exp, nbf, iss. Any failure is the same 401: no claim is echoed.
export async function verifyAccessJwt(env: Env, token: string): Promise<AccessIdentity> {
  const e = env as InstanceEnv;
  const host = teamHost(e);
  if (!host || !e.ACCESS_AUD) throw new AppError("instance_misconfigured", "Instance misconfigured", 500);
  const parts = token.split(".");
  if (parts.length !== 3) throw unauthorized();
  let header: { alg?: unknown; kid?: unknown };
  let claims: Record<string, unknown>;
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlBytes(parts[0]!)));
    claims = JSON.parse(new TextDecoder().decode(b64urlBytes(parts[1]!)));
  } catch {
    throw unauthorized();
  }
  if (header.alg !== "RS256" || typeof header.kid !== "string" || !claims || typeof claims !== "object") throw unauthorized();
  const jwk = await publicKey(env, host, header.kid);
  if (!jwk) throw unauthorized();
  let valid = false;
  try {
    const key = await crypto.subtle.importKey("jwk", { kty: "RSA", n: jwk.n, e: jwk.e }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlBytes(parts[2]!), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  } catch {
    valid = false;
  }
  if (!valid) throw unauthorized();

  const now = Date.now() / 1000;
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(e.ACCESS_AUD)) throw unauthorized();
  if (typeof claims.exp !== "number" || claims.exp + LEEWAY_S <= now) throw unauthorized();
  if (typeof claims.nbf !== "number" || claims.nbf - LEEWAY_S > now) throw unauthorized();
  if (claims.iss !== `https://${host}`) throw unauthorized();

  // Service tokens carry common_name (the client id) and no email.
  const email = typeof claims.email === "string" && claims.email ? claims.email : undefined;
  const commonName = typeof claims.common_name === "string" && claims.common_name ? claims.common_name : undefined;
  const sub = typeof claims.sub === "string" && claims.sub ? claims.sub : commonName;
  if (!sub) throw unauthorized();
  return email ? { sub, email, serviceToken: false } : { sub, serviceToken: commonName !== undefined };
}

// The gate in index.ts: null in public mode; in company mode the identity, or an AppError (401 / 500).
export async function accessGate(request: Request, env: Env): Promise<AccessIdentity | null> {
  const mode = instanceMode(env);
  if (mode === "public") return null;
  const token = request.headers.get("cf-access-jwt-assertion");
  const e = env as InstanceEnv;
  if (mode === "invalid" || !teamHost(e) || !e.ACCESS_AUD) throw new AppError("instance_misconfigured", "Instance misconfigured", 500);
  // A person (SSO JWT) opens every route; a Bearer header they send is theirs, not ours, and is ignored.
  const identity = token ? await verifyAccessJwt(env, token) : null;
  if (identity && !identity.serviceToken) return identity;
  // M23 owner rule: agents are machines, so a shared Access service token never stands in for one. On the agent
  // routes the agent's own token decides (valid or 401); a service-token JWT alone opens /health only.
  const pathname = new URL(request.url).pathname;
  const authorization = request.headers.get("authorization");
  if (authorization !== null && AGENT_PATH.test(pathname)) {
    const id = await agentToken(request, env, authorization);
    return { sub: `agent:${id}`, serviceToken: true, agentTokenId: id };
  }
  if (identity && pathname === "/health") return identity;
  // Owner option A (PR #62): company CI reaches ingest and Re-test with a service token. Both credentials are required:
  // the INGEST_TOKEN bearer is checked here too, so the exemption never depends on the handler alone.
  if (identity && request.method === "POST" && INGEST_PATHS.has(pathname)) {
    await requireIngestToken(request, env);
    return identity;
  }
  throw unauthorized();
}

// Failed attempts only, per IP, fixed one-minute window, checked before the D1 lookup. Successes are not counted, so
// valid agents behind one NAT keep working. A KV read error fails closed (the gate's 500); the count is best-effort.
async function agentToken(request: Request, env: Env, authorization: string): Promise<string> {
  const key = `rl:agent-token-fail:${request.headers.get("cf-connecting-ip") ?? "unknown"}:${Math.floor(Date.now() / 60_000)}`;
  const fails = Number((await env.CACHE.get(key)) ?? 0);
  if (fails >= FAILS_PER_MINUTE) throw new AppError("rate_limited", "Too many failed token attempts, retry in a minute", 429);
  try {
    return await verifyAgentToken(env, authorization);
  } catch (err) {
    if (err instanceof AppError && err.status === 401) await env.CACHE.put(key, String(fails + 1), { expirationTtl: 120 }).catch(() => {});
    throw err;
  }
}
