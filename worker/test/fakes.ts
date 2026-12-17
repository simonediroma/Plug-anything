import { env } from "cloudflare:workers";
import { vi } from "vitest";

// Workers AI and Vectorize exist only remotely: tests replace them with spies.
export function fakeAiAndVectorize() {
  vi.restoreAllMocks();
  const embed = vi.spyOn(env.AI, "run").mockResolvedValue({ shape: [1, 3], data: [[0.1, 0.2, 0.3]] } as never);
  const upsert = vi.spyOn(env.VECTORIZE, "upsert").mockResolvedValue({ mutationId: "m" } as never);
  const query = vi.spyOn(env.VECTORIZE, "query").mockResolvedValue({ matches: [], count: 0 } as never);
  // Ingest enqueues a measured test (M7): never let the real consumer call the LLM provider from tests.
  const enqueue = vi.spyOn(env.TEST_JOBS, "send").mockResolvedValue(undefined as never);
  return { embed, upsert, query, enqueue };
}
