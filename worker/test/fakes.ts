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

// A measured score on the skill's current version, as the M16 consumer stores it (run row + skill_scores row).
export async function seedScore(
  skillId: string,
  s: { model?: string; kind?: "text" | "behaviour"; with?: number; without?: number; tasks?: number; origin?: string; skillUse?: number | null; tokens?: [number, number] | null } = {},
) {
  const version = await env.DB.prepare("SELECT current_version FROM skills WHERE id = ?").bind(skillId).first<string>("current_version");
  const runId = crypto.randomUUID();
  const now = new Date(Date.now() + 1).toISOString();
  const kind = s.kind ?? "text";
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO test_runs (id, skill_id, version_digest, model, key_mode, status, created_at, finished_at, kind) VALUES (?, ?, ?, ?, 'project', 'done', ?, ?, ?)",
    ).bind(runId, skillId, version, s.model ?? "anthropic:claude-haiku-5-5", now, now, kind),
    env.DB.prepare(
      `INSERT INTO skill_scores (skill_id, version_digest, model, kind, score_with, score_without, task_count, task_origin, skill_use, tokens_with, tokens_without, run_id, measured_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      skillId,
      version,
      s.model ?? "anthropic:claude-haiku-5-5",
      kind,
      s.with ?? 80,
      s.without ?? 40,
      s.tasks ?? 3,
      s.origin ?? "generated-from-skill",
      s.skillUse === undefined ? 0.67 : s.skillUse,
      s.tokens === null ? null : (s.tokens ?? [3600, 3000])[0],
      s.tokens === null ? null : (s.tokens ?? [3600, 3000])[1],
      runId,
      now,
    ),
    // What the consumer does on a text score: verified, and updated_at (which also purges cached pages).
    env.DB.prepare(`UPDATE skills SET status = CASE WHEN ? = 'text' THEN 'verified' ELSE status END, updated_at = ? WHERE id = ?`).bind(kind, now, skillId),
  ]);
}
