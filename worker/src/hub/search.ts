import { behaviourScore } from "../catalog/scores";
import type { SkillRow } from "../catalog/store";
import { installHint, serverUrl } from "../skills/proxy";

export const EMBEDDING_MODEL = "@cf/baai/bge-base-en-v1.5";
export const MAX_QUERY_CHARS = 500;
export const DEFAULT_TOKEN_BUDGET = 2000;
const TOP_K = 20;

export type SearchArgs = {
  query: string;
  context?: { agentType?: "software" | "robot"; license?: string };
  maxTokenBudget?: number;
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

function describe(env: Env, row: SkillRow): string {
  const lines = [row.description, `skillUri: ${skillUri(row.id)}`, `serverUrl: ${serverUrl(env, row.id)}`, `status: ${row.status}`];
  // Only measured scores, always with model and task count.
  if (row.score_with !== null && row.score_without !== null && row.score_model && row.score_tasks) {
    lines.push(`score: ${row.score_with} with / ${row.score_without} without (model ${row.score_model}, ${row.score_tasks} tasks)`);
  }
  const b = behaviourScore(row);
  if (b) lines.push(`behaviour score: ${b.with} with / ${b.without} without (model ${b.model}, ${b.detail})`);
  return lines.join("\n");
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
  // D1 is the source of truth: index metadata can lag behind it.
  const hits = rows
    .filter((r) => (!robot || r.has_embodied === 1) && (!license || r.license === license))
    // Verified before unverified, then similarity: never similarity alone (search poisoning).
    .sort((a, b) => Number(b.status === "verified") - Number(a.status === "verified") || similarity.get(b.id)! - similarity.get(a.id)!)
    .map((r) => {
      const installUrl = serverUrl(env, r.id);
      return { id: r.id, title: r.name, url: `${env.APP_URL}/skills/${r.id}`, text: describe(env, r), installUrl, installHint: installHint(installUrl) };
    });

  return fitBudget(hits, warnings, args.maxTokenBudget ?? DEFAULT_TOKEN_BUDGET);
}
