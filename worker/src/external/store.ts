import { toDatedScore, type DatedScore, type ScoreRow } from "../catalog/scores";
import type { ExternalSkill } from "./list";

// The latest finished run per (version, model). Every measured score is published, gains and losses alike.
export async function externalScores(env: Env, skills: ExternalSkill[]): Promise<Map<string, DatedScore[]>> {
  const out = new Map<string, DatedScore[]>();
  const { results } = await env.DB.prepare(
    `SELECT external_id AS skill_id, version, model, 'text' AS kind, score_with, score_without, task_count, task_origin, skill_use, tokens_with,
            tokens_without, max(finished_at) AS measured_at
     FROM external_runs WHERE status = 'done' GROUP BY external_id, version, model ORDER BY model`,
  ).all<ScoreRow & { version: string }>();
  const current = new Map(skills.map((s) => [s.id, s.version]));
  for (const r of results) if (current.get(r.skill_id) === r.version) out.set(r.skill_id, [...(out.get(r.skill_id) ?? []), toDatedScore(r)]);
  return out;
}

// The smallest gain over its models, the rule `search` uses: one lucky run never lifts a skill. null = not measured.
export const minGain = (scores: DatedScore[]): number | null => (scores.length ? Math.min(...scores.map((s) => s.with - s.without)) : null);
