import { decryptSecret, encryptSecret } from "../lib/crypto";
import { AppError } from "../lib/errors";
import { enforceRateLimit } from "../lib/ratelimit";
import { BYOK_PROVIDERS, checkKey, defaultModel, isByokProvider, supportedModels, type ByokProvider, type Credential, type KeyCheck } from "../lib/llm";
import type { SessionUser } from "./oauth";

export type KeyInfo = { provider: ByokProvider; last4: string; createdAt: string };
type KeyRow = { github_id: number; provider: ByokProvider; ciphertext: ArrayBuffer; iv: ArrayBuffer; model: string | null };

// Printable ASCII, no spaces: the key ends up in an HTTP header.
const KEY_RE = /^[\x21-\x7e]{8,512}$/;
const CHECKS_PER_MINUTE = 10; // each save makes one provider call
// Run preference when a contributor has several keys: the reference model's own provider first; the M20 providers
// come last, so contributors who already had keys keep running on the same one.
const PREFERENCE =
  "CASE provider WHEN 'anthropic' THEN 0 WHEN 'openrouter' THEN 1 WHEN 'openai' THEN 2 WHEN 'google' THEN 3 WHEN 'nvidia' THEN 4 ELSE 5 END";

// Fixed messages per check result: never the provider's body. Only 429/5xx/network (thrown) say "retry later".
const CHECK_ERRORS: Record<Exclude<KeyCheck, "accepted">, (p: ByokProvider) => AppError> = {
  rejected: (p) => new AppError("key_rejected", `${p} rejected this key`, 400),
  unusable: (p) => new AppError("key_unusable", `${p} refused to serve this key (e.g. unsupported location or project)`, 400),
  model_unavailable: (p) => new AppError("model_unavailable", `${p} does not serve this model for this key`, 400),
  payment_required: (p) => new AppError("payment_required", `${p} requires payment or credits on this key`, 400),
  bad_request: (p) => new AppError("check_failed", `${p} refused the key check request`, 400),
};

// Binds a ciphertext to its row: the account's immutable GitHub id (CR-3), never the login, which can change hands.
const aad = (githubId: number, provider: ByokProvider) => `${githubId}:${provider}`;

export function parseProvider(v: unknown): ByokProvider {
  if (!isByokProvider(v)) throw new AppError("unknown_provider", `provider must be one of ${BYOK_PROVIDERS.join(", ")}`, 400);
  return v;
}

function parseModel(env: Env, provider: ByokProvider, v: unknown): string | null {
  const model = v === undefined || v === null || v === "" ? null : v;
  const ok = model === null ? defaultModel(provider, env.TEST_MODEL) !== null : typeof model === "string" && supportedModels(provider).includes(model);
  if (!ok) throw new AppError("unsupported_model", `model must be one of ${supportedModels(provider).join(", ")} for ${provider}`, 400);
  return model as string | null;
}

// Validates, checks the key with the provider, then stores it encrypted. Errors never echo the key.
export async function saveKey(env: Env, user: SessionUser, input: { provider?: unknown; key?: unknown; model?: unknown }): Promise<KeyInfo> {
  const provider = parseProvider(input.provider);
  const key = input.key;
  if (typeof key !== "string" || !KEY_RE.test(key)) throw new AppError("invalid_key", "key must be 8-512 printable characters without spaces", 400);
  const model = parseModel(env, provider, input.model);

  await enforceRateLimit(env.CACHE, `keys:${user.id}`, CHECKS_PER_MINUTE);
  let result: KeyCheck;
  try {
    result = await checkKey({ provider, apiKey: key, ...(model ? { model } : {}) });
  } catch {
    throw new AppError("provider_unavailable", `Could not reach ${provider} to check the key, retry later`, 502);
  }
  if (result !== "accepted") throw CHECK_ERRORS[result](provider);

  const { ciphertext, iv } = await encryptSecret(env.KEY_ENCRYPTION_KEY, key, aad(user.id, provider));
  const createdAt = new Date().toISOString();
  const last4 = key.slice(-4);
  await env.DB.prepare(
    `INSERT INTO contributor_keys (github_id, github_login, provider, ciphertext, iv, model, last4, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (github_id, provider) DO UPDATE SET github_login = excluded.github_login, ciphertext = excluded.ciphertext, iv = excluded.iv,
       model = excluded.model, last4 = excluded.last4, created_at = excluded.created_at`,
  )
    .bind(user.id, user.login, provider, ciphertext, iv, model, last4, createdAt)
    .run();
  return { provider, last4, createdAt };
}

export async function listKeys(env: Env, githubId: number): Promise<KeyInfo[]> {
  const { results } = await env.DB.prepare(
    "SELECT provider, last4, created_at AS createdAt FROM contributor_keys WHERE github_id = ? ORDER BY provider",
  )
    .bind(githubId)
    .all<KeyInfo>();
  return results;
}

export async function deleteKey(env: Env, githubId: number, provider: ByokProvider): Promise<boolean> {
  const res = await env.DB.prepare("DELETE FROM contributor_keys WHERE github_id = ? AND provider = ?").bind(githubId, provider).run();
  return res.meta.changes > 0;
}

// Each sign-in refreshes the display login of the account's keys (renames).
export async function refreshLogin(env: Env, user: SessionUser): Promise<void> {
  await env.DB.prepare("UPDATE contributor_keys SET github_login = ? WHERE github_id = ?").bind(user.login, user.id).run();
}

// Decrypted only here, at use, by the test consumer. null = no usable key: the run falls back to the project key and the cap.
export async function contributorCredential(env: Env, githubId: number): Promise<(Credential & { model: string }) | null> {
  const { results } = await env.DB.prepare(
    `SELECT github_id, provider, ciphertext, iv, model FROM contributor_keys WHERE github_id = ? ORDER BY ${PREFERENCE}`,
  )
    .bind(githubId)
    .all<KeyRow>();
  for (const row of results) {
    const model = row.model ?? defaultModel(row.provider, env.TEST_MODEL);
    if (!model || !supportedModels(row.provider).includes(model)) continue;
    try {
      const apiKey = await decryptSecret(env.KEY_ENCRYPTION_KEY, new Uint8Array(row.ciphertext), new Uint8Array(row.iv), aad(row.github_id, row.provider));
      return { provider: row.provider, apiKey, model };
    } catch {
      // Never log the error object: no key material, only which row failed.
      console.error("contributor key unreadable", { provider: row.provider });
    }
  }
  return null;
}
