import { enforceRateLimit } from "../../lib/ratelimit";

// Registry bodies live in KV under a generation: ingestSkill writes a new generation, so every cached body
// is dropped at once without listing keys. KV is eventually consistent: other locations may serve the old
// generation for up to a minute; the TTL bounds storage of abandoned generations.
const GEN_KEY = "registry:gen";
const TTL_SECONDS = 3600;
const RATE_LIMIT_PER_MINUTE = 60;

export const PUBLIC_HEADERS = { "access-control-allow-origin": "*", "cache-control": "public, max-age=300", "x-content-type-options": "nosniff" };

export async function invalidateRegistryCache(env: Env): Promise<void> {
  await env.CACHE.put(GEN_KEY, crypto.randomUUID());
}

export function rateLimit(request: Request, env: Env): Promise<void> {
  return enforceRateLimit(env.CACHE, `registry:${request.headers.get("cf-connecting-ip") ?? "unknown"}`, RATE_LIMIT_PER_MINUTE);
}

// `key` must be bounded (KV keys ≤ 512 bytes): callers validate every request-derived part first.
// Only cache misses count against the rate limit; errors thrown by `build` are never cached.
export async function cachedJson(request: Request, env: Env, key: string, build: () => Promise<unknown>, contentType = "application/json"): Promise<Response> {
  const kvKey = `registry:${(await env.CACHE.get(GEN_KEY)) ?? "0"}:${key}`;
  let body = await env.CACHE.get(kvKey);
  if (body === null) {
    await rateLimit(request, env);
    body = JSON.stringify(await build());
    await env.CACHE.put(kvKey, body, { expirationTtl: TTL_SECONDS });
  }
  return new Response(body, { headers: { ...PUBLIC_HEADERS, "content-type": contentType } });
}
