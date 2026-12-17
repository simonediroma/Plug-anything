import { AppError } from "./errors";

// Fixed one-minute window per key in KV. KV is eventually consistent, so the
// limit is approximate across locations — enough to blunt abuse of a public endpoint.
export async function enforceRateLimit(kv: KVNamespace, key: string, limit: number): Promise<void> {
  const windowKey = `rl:${key}:${Math.floor(Date.now() / 60_000)}`;
  const count = Number((await kv.get(windowKey)) ?? 0);
  if (count >= limit) throw new AppError("rate_limited", "Too many requests, retry in a minute", 429);
  await kv.put(windowKey, String(count + 1), { expirationTtl: 120 });
}
