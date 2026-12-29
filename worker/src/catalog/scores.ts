// CR-7 (M16): every measured score is shown per model and kind, one row each, from skill_scores. One helper feeds the
// skill page, its Markdown twin, `search` and `fetch` (lesson M14), so no surface can show a number without its
// model, tasks and their origin, or a behaviour score without its declaration. No average across models, anywhere.

import { isFreeTier, isProvider } from "../lib/llm";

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
  // M17: a benchmark-suite score: runs per item, the 95 % interval over items of each side (percent), and for
  // behaviour pass^k (share of items passed in every run). Absent on other scores, so their outputs do not change.
  // An interval is null when it is not available (fewer than 2 items), never zero-width.
  suite?: { runs: number; withInterval: [number, number] | null; withoutInterval: [number, number] | null; passAllWith?: number; passAllWithout?: number };
};

export type ScoreRow = {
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
  measured_at: string;
  runs?: number | null;
  with_low?: number | null;
  with_high?: number | null;
  without_low?: number | null;
  without_high?: number | null;
  pass_all_with?: number | null;
  pass_all_without?: number | null;
};

const pair = (lo: number | null | undefined, hi: number | null | undefined): [number, number] | null => (lo == null || hi == null ? null : [lo, hi]);
const suiteOf = (r: ScoreRow): Score["suite"] | undefined =>
  r.runs == null
    ? undefined
    : {
        runs: r.runs,
        withInterval: pair(r.with_low, r.with_high),
        withoutInterval: pair(r.without_low, r.without_high),
        ...(r.pass_all_with != null && r.pass_all_without != null ? { passAllWith: r.pass_all_with, passAllWithout: r.pass_all_without } : {}),
      };

export const toScore = (r: ScoreRow): Score => ({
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
  ...(suiteOf(r) ? { suite: suiteOf(r) } : {}),
});

// With its date, for the evaluation documents and the evaluations page (CR-11). Kept apart from Score, which `search`
// and `fetch` return as is.
export type DatedScore = Score & { measuredAt: string };
export const toDatedScore = (r: ScoreRow): DatedScore => ({ ...toScore(r), measuredAt: r.measured_at });

export const getScores = (env: Env, skillIds: string[]): Promise<Map<string, Score[]>> => readScores(env, skillIds, toScore);
export const getDatedScores = (env: Env, skillIds: string[]): Promise<Map<string, DatedScore[]>> => readScores(env, skillIds, toDatedScore);

// Scores of each skill's current version, text before behaviour, then by model.
async function readScores<T>(env: Env, skillIds: string[], map: (r: ScoreRow) => T): Promise<Map<string, T[]>> {
  const out = new Map<string, T[]>();
  if (skillIds.length === 0) return out;
  const { results } = await env.DB.prepare(
    `SELECT sc.* FROM skill_scores sc JOIN skills s ON s.id = sc.skill_id AND s.current_version = sc.version_digest
     WHERE sc.skill_id IN (${skillIds.map(() => "?").join(", ")}) ORDER BY sc.kind DESC, sc.model`,
  )
    .bind(...skillIds)
    .all<ScoreRow>();
  for (const r of results) out.set(r.skill_id, [...(out.get(r.skill_id) ?? []), map(r)]);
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
  // M17: suite scores carry their interval, runs and, for behaviour, pass^k.
  const q = s.suite;
  const interval = (v: number, i: [number, number] | null | undefined) =>
    !q ? String(v) : i ? `${v} (95% interval ${i[0]}–${i[1]})` : `${v} (interval not available: fewer than 2 items)`;
  const runs = q ? ` × ${q.runs} run${q.runs === 1 ? "" : "s"}` : "";
  // With 1 run per item the interval says nothing about run-to-run variation: the row says so.
  const oneRun = q?.runs === 1 ? "; 1 run per item: the interval shows the spread between items only" : "";
  const all = (share: number) => `${Math.round(share * s.tasks)}/${s.tasks}`;
  const passK =
    q?.passAllWith !== undefined
      ? `; ${q.runs === 1 ? "passed in its single run" : `passed in all ${q.runs} runs`}: ${all(q.passAllWith)} with, ${all(q.passAllWithout!)} without`
      : "";
  return {
    model: s.model,
    kind: s.kind === "behaviour" ? `behaviour (${BEHAVIOUR_NOTE})` : "text",
    with: interval(s.with, q?.withInterval),
    without: interval(s.without, q?.withoutInterval),
    tasks: `${s.tasks} ${unit}${s.tasks === 1 ? "" : "s"}${runs}, ${originLabel(s.taskOrigin)}${passK}${oneRun}`,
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

// M18 (CR-7): the caller's model in `search` (`io.pluganything/model`). Caller-controlled text: a strict pattern and a
// length cap before anything else reads it.
export const MODEL_ARG_RE = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,99}$/;

// A model as the caller or a stored `provider:model` ref names it. `vendor` is the model's maker ("" when the name does
// not say), `date` a snapshot ("" when undated). Two names are the same model when their bases are equal, their vendors
// are equal or one is unknown, and their dates are equal or one is undated (PR #68 review: `unsloth/qwen4-35b-a3b` is
// not `qwen/qwen4-35b-a3b`, and two dated snapshots are two models).
export type ModelId = { vendor: string; base: string; date: string };

// First-party APIs name the vendor; routers and hosts (OpenRouter, NVIDIA, Azure, Bedrock, Vertex) do not.
const VENDOR_PREFIX: Record<string, string> = { anthropic: "anthropic", openai: "openai", google: "google" };
const HOST_PREFIX = new Set(["nvidia", "openrouter", "azure", "bedrock", "vertex"]);
// Bedrock ids: `[region.]vendor.model[-vN[:N]]`, e.g. `us.anthropic.claude-haiku-5-5-20261001-v1:0`.
const BEDROCK = /^(?:(?:us|eu|apac|global|us-gov|ca|jp|au)\.)?(anthropic|meta|amazon|mistral|cohere|ai21|deepseek|qwen|openai|writer)\.(.+?)(?:-v\d+(?::\d+)?)?$/;
const DATE = /[-@](\d{8}|\d{4}-\d{2}-\d{2})$/;

export function parseModel(value: string): ModelId | null {
  let m = value.trim().toLowerCase();
  let vendor = "";
  const prefix = /^([a-z0-9-]+):(.*)$/.exec(m);
  if (prefix && (prefix[1]! in VENDOR_PREFIX || HOST_PREFIX.has(prefix[1]!))) {
    vendor = VENDOR_PREFIX[prefix[1]!] ?? "";
    m = prefix[2]!;
  }
  m = m.replace(/:free$/, ""); // OpenRouter's free variant of the same model
  const bedrock = BEDROCK.exec(m);
  if (bedrock) [vendor, m] = [bedrock[1]!, bedrock[2]!];
  else if (m.includes("/")) [vendor, m] = [m.slice(0, m.lastIndexOf("/")), m.slice(m.lastIndexOf("/") + 1)];
  m = m.replace(/-latest$/, "");
  const date = DATE.exec(m)?.[1]?.replace(/-/g, "") ?? "";
  const base = m.replace(DATE, "").replace(/\./g, "-");
  return base ? { vendor, base, date } : null;
}

export const sameModel = (a: ModelId, b: ModelId): boolean =>
  a.base === b.base && (!a.vendor || !b.vendor || a.vendor === b.vendor) && (!a.date || !b.date || a.date === b.date);

// The model as the hub writes it back (search text, activity log): `[vendor/]base[@date]`.
export const modelLabel = (m: ModelId): string => `${m.vendor ? `${m.vendor}/` : ""}${m.base}${m.date ? `@${m.date}` : ""}`;

export const scoresOnModel = (scores: Score[], model: ModelId): Score[] =>
  scores.filter((s) => {
    const stored = parseModel(s.model);
    return stored !== null && sameModel(model, stored);
  });

// The `io.pluganything/model` argument: pattern and length cap first, then parsed. null = invalid.
export const readModelArg = (v: unknown): ModelId | null => (typeof v === "string" && MODEL_ARG_RE.test(v) ? parseModel(v) : null);
