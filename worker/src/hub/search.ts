import { getScores, modelLabel, scoreLine, scoresOnModel, type ModelId, type Score } from "../catalog/scores";
import type { SkillRow } from "../catalog/store";
import { installHint, serverUrl } from "../skills/proxy";

export const EMBEDDING_MODEL = "@cf/baai/bge-base-en-v1.5";
export const MAX_QUERY_CHARS = 500;
export const DEFAULT_TOKEN_BUDGET = 2000;
const TOP_K = 20;
// Owner decision (PR #68 review): a measured gain lifts a skill only among relevant results, those with a similarity of
// at least this factor × the best similarity in the response. Gain alone must not outrank relevance (search poisoning).
export const RELEVANCE_FACTOR = 0.5;

export type SearchArgs = {
  query: string;
  context?: { agentType?: "software" | "robot"; license?: string };
  maxTokenBudget?: number;
  // M18: the caller's model (`io.pluganything/model`), already validated and parsed.
  model?: ModelId;
};
export type SearchHit = { id: string; title: string; url: string; text: string; installUrl: string; installHint: string };
export type SearchResponse = { results: SearchHit[]; warnings: string[] };

export async function embed(env: Env, text: string): Promise<number[]> {
  const out = (await env.AI.run(EMBEDDING_MODEL, { text: [text] })) as { data: number[][] };
  return out.data[0]!;
}

export function skillUri(id: string): string {
  return `skill://${id}/SKILL.md`;
}

// Only measured scores, one line per model and kind (CR-7), each with its tasks and their origin; no average.
// M18: with the caller's model, its scores come first, or a line saying there is none; the other models' follow.
function describe(env: Env, row: SkillRow, scores: Score[], model?: ModelId): string {
  const lines = [row.description, `skillUri: ${skillUri(row.id)}`, `serverUrl: ${serverUrl(env, row.id)}`, `status: ${row.status}`];
  if (model === undefined) return [...lines, ...scores.map(scoreLine)].join("\n");
  const mine = scoresOnModel(scores, model);
  const others = scores.filter((s) => !mine.includes(s));
  return [...lines, ...(mine.length ? mine.map(scoreLine) : [`no score measured on ${modelLabel(model)}`]), ...others.map(scoreLine)].join("\n");
}

// M18 ranking tier on the caller's model: 0 = a gain on a benchmark suite, 1 = another measured gain, 2 = the rest.
// Text scores only (behaviour never ranks). A suite score, where there is one, replaces the others; the same model on
// two providers counts by its smaller gain, so a lucky run never lifts a skill (lesson M14: scores are noisy).
function tierOn(scores: Score[]): { tier: number; gain: number } {
  const text = scores.filter((s) => s.kind === "text");
  const suite = text.filter((s) => s.taskOrigin.startsWith("suite:"));
  const basis = suite.length ? suite : text;
  const gain = basis.length ? Math.min(...basis.map((s) => s.with - s.without)) : 0;
  return gain > 0 ? { tier: suite.length ? 0 : 1, gain } : { tier: 2, gain: 0 };
}

// Size as the agent receives it: the JSON results block plus one text block per warning.
function responseChars({ results, warnings }: SearchResponse): number {
  return JSON.stringify({ results }).length + warnings.reduce((n, w) => n + w.length, 0);
}

// Drops whole results from the tail (lowest ranked) until the response fits; never truncates an entry.
function fitBudget(all: SearchHit[], warnings: string[], budget: number): SearchResponse {
  const withDrop = (results: SearchHit[]): SearchResponse =>
    results.length === all.length
      ? { results, warnings }
      : { results, warnings: [...warnings, `${all.length - results.length} of ${all.length} results dropped to fit maxTokenBudget ${budget}`] };
  let response = withDrop(all);
  while (response.results.length > 0 && responseChars(response) / 4 > budget) response = withDrop(response.results.slice(0, -1));
  return response;
}

export async function searchSkills(env: Env, args: SearchArgs): Promise<SearchResponse> {
  const warnings: string[] = [];
  let query = args.query;
  if (query.length > MAX_QUERY_CHARS) {
    query = query.slice(0, MAX_QUERY_CHARS);
    warnings.push(`query truncated to ${MAX_QUERY_CHARS} characters`);
  }
  const robot = args.context?.agentType === "robot";
  const license = args.context?.license;

  const filter: VectorizeVectorMetadataFilter = {};
  if (robot) filter.hasEmbodied = true;
  if (license) filter.license = license;
  const { matches } = await env.VECTORIZE.query(await embed(env, query), {
    topK: TOP_K,
    ...(Object.keys(filter).length ? { filter } : {}),
  });
  if (matches.length === 0) return { results: [], warnings };

  const similarity = new Map(matches.map((m) => [m.id, m.score]));
  const { results: rows } = await env.DB.prepare(`SELECT * FROM skills WHERE id IN (${matches.map(() => "?").join(", ")})`)
    .bind(...matches.map((m) => m.id))
    .all<SkillRow>();
  const scores = await getScores(env, rows.map((r) => r.id));
  // D1 is the source of truth: index metadata can lag behind it.
  const ranked = rows
    .filter((r) => (!robot || r.has_embodied === 1) && (!license || r.license === license))
    // Verified before unverified, then similarity: never similarity alone (search poisoning).
    .sort((a, b) => Number(b.status === "verified") - Number(a.status === "verified") || similarity.get(b.id)! - similarity.get(a.id)!);
  const model = args.model;
  if (model !== undefined) {
    // M18: among relevant results, measured gain on the caller's model first, by gain; the rest keep the order above
    // (a stable sort). Nothing hidden.
    const floor = RELEVANCE_FACTOR * Math.max(...ranked.map((r) => similarity.get(r.id)!));
    const tier = new Map(
      ranked.map((r) => [r.id, similarity.get(r.id)! >= floor ? tierOn(scoresOnModel(scores.get(r.id) ?? [], model)) : { tier: 2, gain: 0 }]),
    );
    ranked.sort((a, b) => tier.get(a.id)!.tier - tier.get(b.id)!.tier || tier.get(b.id)!.gain - tier.get(a.id)!.gain);
  }
  const hits = ranked.map((r) => {
    const installUrl = serverUrl(env, r.id);
    return { id: r.id, title: r.name, url: `${env.APP_URL}/skills/${r.id}`, text: describe(env, r, scores.get(r.id) ?? [], model), installUrl, installHint: installHint(installUrl) };
  });

  return fitBudget(hits, warnings, args.maxTokenBudget ?? DEFAULT_TOKEN_BUDGET);
}
