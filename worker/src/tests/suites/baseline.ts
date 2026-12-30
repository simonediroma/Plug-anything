// M17 (CR-6): the "without" side of a suite depends only on the suite version and the model, so it is measured once and
// reused by every later skill on that suite and model, as long as runs and items are the same (config can shrink them).
export type BaselineKey = { suite: string; version: string; model: string; kind: "text" | "behaviour" };

// The suite run whose units hold the without results, or null: then this run measures its own.
export async function findBaseline(env: Env, k: BaselineKey, runs: number, items: number): Promise<string | null> {
  return env.DB.prepare("SELECT run_id FROM suite_baselines WHERE suite = ? AND version = ? AND model = ? AND kind = ? AND runs = ? AND items = ?")
    .bind(k.suite, k.version, k.model, k.kind, runs, items)
    .first<string>("run_id");
}

// The first finished measurement stays; one with other runs or items (config changed) replaces it.
export function recordBaseline(env: Env, k: BaselineKey, runs: number, items: number, runId: string, costUsd: number, at: string): D1PreparedStatement {
  return env.DB.prepare(
    `INSERT INTO suite_baselines (suite, version, model, kind, runs, items, run_id, cost_usd, measured_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (suite, version, model, kind) DO UPDATE SET runs = excluded.runs, items = excluded.items, run_id = excluded.run_id,
       cost_usd = excluded.cost_usd, measured_at = excluded.measured_at
     WHERE suite_baselines.runs != excluded.runs OR suite_baselines.items != excluded.items`,
  ).bind(k.suite, k.version, k.model, k.kind, runs, items, runId, costUsd, at);
}
