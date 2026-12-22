import { bytesToBase64Url } from "../lib/crypto";
import { AppError } from "../lib/errors";

// Per-agent tokens (M23, CR-9), company mode only. A token is "pa_agt_" + 32 random bytes in base64url (256 bits):
// D1 keeps only its SHA-256 hex hash (no salt: nothing to brute-force at that entropy), and the plain token is shown once.
const PREFIX = "pa_agt_";
const TOKEN_RE = /^pa_agt_[A-Za-z0-9_-]{43}$/;
const BEARER_RE = /^Bearer +(\S+)$/i;
export const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const USED_TTL_S = 60; // last_used_at is written about once a minute per token (best-effort)

export type AgentTokenRow = { id: string; name: string; createdBy: string; createdAt: string; lastUsedAt: string | null; revokedAt: string | null };

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Trimmed, 1–80 characters; rendered escaped by the page.
export function parseName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  const length = [...name].length;
  if (length < 1 || length > 80) throw new AppError("invalid_request", "Name must be 1–80 characters", 400);
  return name;
}

export async function createAgentToken(env: Env, name: string, createdBy: string): Promise<{ id: string; token: string }> {
  const token = PREFIX + bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO agent_tokens (id, name, token_hash, created_by, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(id, parseName(name), await hashToken(token), createdBy, new Date().toISOString())
    .run();
  return { id, token };
}

export async function listAgentTokens(env: Env): Promise<AgentTokenRow[]> {
  const { results } = await env.DB.prepare(
    "SELECT id, name, created_by AS createdBy, created_at AS createdAt, last_used_at AS lastUsedAt, revoked_at AS revokedAt FROM agent_tokens ORDER BY created_at DESC",
  ).all<AgentTokenRow>();
  return results;
}

// Sets revoked_at once; false when the id is unknown.
export async function revokeAgentToken(env: Env, id: string): Promise<boolean> {
  await env.DB.prepare("UPDATE agent_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL").bind(new Date().toISOString(), id).run();
  return (await env.DB.prepare("SELECT 1 AS x FROM agent_tokens WHERE id = ?").bind(id).first()) !== null;
}

const unauthorized = () => new AppError("unauthorized", "A valid agent token or Cloudflare Access token is required", 401);

// `Authorization: Bearer pa_agt_…` → the token id, or 401 (malformed, unknown or revoked; the token is never echoed).
// Looked up by its SHA-256 hash; revocation is read on every call, so it takes effect at once. No constant-time compare
// (PR #62 review): the row is found by the hash itself, and the lookup's timing reveals only whether the SHA-256 of a
// 256-bit secret exists, which an attacker cannot steer towards a real token.
export async function verifyAgentToken(env: Env, authorization: string): Promise<string> {
  const token = BEARER_RE.exec(authorization)?.[1];
  if (!token || !TOKEN_RE.test(token)) throw unauthorized();
  const row = await env.DB.prepare("SELECT id, revoked_at FROM agent_tokens WHERE token_hash = ?")
    .bind(await hashToken(token))
    .first<{ id: string; revoked_at: string | null }>();
  if (!row || row.revoked_at !== null) throw unauthorized();
  return row.id;
}

// After the response: about one D1 write a minute per token (KV marker), never in the request's way. Best-effort:
// the KV get-then-put is not atomic and KV is eventually consistent, so concurrent requests or two locations can write
// more than once a minute.
export async function touchAgentToken(env: Env, id: string): Promise<void> {
  try {
    const marker = `agent-token-used:${id}`;
    if (await env.CACHE.get(marker)) return;
    await env.CACHE.put(marker, "1", { expirationTtl: USED_TTL_S });
    await env.DB.prepare("UPDATE agent_tokens SET last_used_at = ? WHERE id = ?").bind(new Date().toISOString(), id).run();
  } catch {
    // usage bookkeeping must never break a response
  }
}
