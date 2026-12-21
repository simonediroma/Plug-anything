import { AppError } from "./errors";

// Company instance mode (M22, CR-9): every request needs a Cloudflare Access JWT (`Cf-Access-Jwt-Assertion`).
// Public mode (unset, "public" or any other value) changes nothing.
export type InstanceEnv = Env & { INSTANCE_MODE?: string; ACCESS_TEAM_DOMAIN?: string; ACCESS_AUD?: string };
// From verified claims only; handlers get it for M23 logging.
export type AccessIdentity = { sub: string; email?: string; serviceToken: boolean };

const CERTS_TTL_S = 3600; // KV keeps the team's keys at most 1 h
const REFETCH_MS = 60_000; // an unknown kid refetches at most once a minute (key rotation)
const HOST_RE = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

let warnedMode = false;
export function isCompany(env: Env): boolean {
  const mode = (env as InstanceEnv).INSTANCE_MODE;
  if (mode && mode !== "public" && mode !== "company" && !warnedMode) {
    warnedMode = true;
    console.log("INSTANCE_MODE: unknown value, running as public");
  }
  return mode === "company";
}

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

type Certs = { fetchedAt: number; keys: (JsonWebKey & { kid?: string })[] };

async function fetchCerts(env: Env, host: string): Promise<Certs | null> {
  const res = await fetch(`https://${host}/cdn-cgi/access/certs`);
  if (!res.ok) return null;
  const body = (await res.json().catch(() => null)) as { keys?: unknown } | null;
  if (!body || !Array.isArray(body.keys)) return null;
  const certs = { fetchedAt: Date.now(), keys: body.keys as Certs["keys"] };
  await env.CACHE.put(`access:certs:${host}`, JSON.stringify(certs), { expirationTtl: CERTS_TTL_S });
  return certs;
}

// Cached keys; one refetch when the kid is unknown and the cache is older than a minute.
async function publicKey(env: Env, host: string, kid: string): Promise<JsonWebKey | null> {
  let certs = await env.CACHE.get<Certs>(`access:certs:${host}`, "json");
  if (!certs || (!certs.keys.some((k) => k.kid === kid) && Date.now() - certs.fetchedAt > REFETCH_MS)) {
    certs = (await fetchCerts(env, host)) ?? certs;
  }
  return certs?.keys.find((k) => k.kid === kid && k.kty === "RSA") ?? null;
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
  if (typeof claims.exp !== "number" || claims.exp <= now) throw unauthorized();
  if (typeof claims.nbf !== "number" || claims.nbf > now) throw unauthorized();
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
  if (!isCompany(env)) return null;
  const token = request.headers.get("cf-access-jwt-assertion");
  const e = env as InstanceEnv;
  if (!teamHost(e) || !e.ACCESS_AUD) throw new AppError("instance_misconfigured", "Instance misconfigured", 500);
  if (!token) throw unauthorized();
  return verifyAccessJwt(env, token);
}
