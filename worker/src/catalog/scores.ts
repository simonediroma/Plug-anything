// CR-7 (M16): every measured score is shown per model and kind, one row each, from skill_scores. One helper feeds the
// skill page, its Markdown twin, `search` and `fetch` (lesson M14), so no surface can show a number without its
// model, tasks and their origin, or a behaviour score without its declaration. No average across models, anywhere.

import { isFreeTier } from "../lib/llm";

// CR-5: the behaviour score is never shown without its declaration, so it cannot read as a robot test.
export const BEHAVIOUR_NOTE = "simulated tools — no physics, no robot";

export type Score = {
  model: string;
  kind: "text" | "behaviour";
  with: number;
  without: number;
  tasks: number;
  taskOrigin: string;
  skillUse: number | null;
  tokensWith: number | null;
  tokensWithout: number | null;
  note?: string;
  // CR-8: the model is priced 0 on a provider's free tier. Read from today's PRICES, not stored with the run: a model
  // that later gets a price loses the label on its older scores (documented in docs/deploy-setup.md).
  freeTier?: true;
};

type ScoreRow = {
  skill_id: string;
  model: string;
  kind: "text" | "behaviour";
  score_with: number;
  score_without: number;
  task_count: number;
  task_origin: string;
  skill_use: number | null;
  tokens_with: number | null;
  tokens_without: number | null;
};

const toScore = (r: ScoreRow): Score => ({
  model: r.model,
  kind: r.kind,
  with: r.score_with,
  without: r.score_without,
  tasks: r.task_count,
  taskOrigin: r.task_origin,
  skillUse: r.skill_use,
  tokensWith: r.tokens_with,
  tokensWithout: r.tokens_without,
  ...(r.kind === "behaviour" ? { note: BEHAVIOUR_NOTE } : {}),
  ...(isFreeTier(r.model) ? { freeTier: true as const } : {}),
});

// Scores of each skill's current version, text before behaviour, then by model.
export async function getScores(env: Env, skillIds: string[]): Promise<Map<string, Score[]>> {
  const out = new Map<string, Score[]>();
  if (skillIds.length === 0) return out;
  const { results } = await env.DB.prepare(
    `SELECT sc.* FROM skill_scores sc JOIN skills s ON s.id = sc.skill_id AND s.current_version = sc.version_digest
     WHERE sc.skill_id IN (${skillIds.map(() => "?").join(", ")}) ORDER BY sc.kind DESC, sc.model`,
  )
    .bind(...skillIds)
    .all<ScoreRow>();
  for (const r of results) out.set(r.skill_id, [...(out.get(r.skill_id) ?? []), toScore(r)]);
  return out;
}

export function originLabel(origin: string): string {
  if (origin === "author") return "written by the author";
  if (origin === "generated-from-skill") return "generated from the skill";
  if (origin === "generated-independent") return "generated independently of the skill";
  if (origin.startsWith("suite:")) return `benchmark suite ${origin.slice("suite:".length)}`;
  return origin;
}

// The cells of one row, in display order: every surface renders these strings and only these.
export function scoreCells(s: Score) {
  const unit = s.kind === "behaviour" ? "scenario" : "task";
  const tokens = s.tokensWith === null || s.tokensWithout === null ? "not measured" : `${s.tokensWith} with / ${s.tokensWithout} without`;
  return {
    model: s.model,
    kind: s.kind === "behaviour" ? `behaviour (${BEHAVIOUR_NOTE})` : "text",
    with: String(s.with),
    without: String(s.without),
    tasks: `${s.tasks} ${unit}${s.tasks === 1 ? "" : "s"}, ${originLabel(s.taskOrigin)}`,
    skillUse: s.skillUse === null ? "not measured" : `${Math.round(s.skillUse * 100)}%`,
    // CR-8: a model priced 0 on a free tier says so next to its token cost.
    tokens: tokens + (s.freeTier ? " (free tier)" : ""),
  };
}

// One line per score for plain-text surfaces (`search`).
export function scoreLine(s: Score): string {
  const c = scoreCells(s);
  return `${s.kind} score on ${c.model}: ${c.with} with / ${c.without} without (${c.tasks}${s.note ? `; ${s.note}` : ""}; skill use ${c.skillUse}; tokens ${c.tokens})`;
}
