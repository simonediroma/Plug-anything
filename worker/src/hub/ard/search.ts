import { AppError } from "../../lib/errors";
import { embed, MAX_QUERY_CHARS, RELEVANCE_FACTOR } from "../search";
import { PUBLIC_HEADERS, rateLimit } from "../registry/cache";
import { skillEntries } from "./entries";
import { parseFilter } from "./filter";

const MAX_BODY_BYTES = 16 * 1024;
const TOP_K = 100; // Vectorize's maximum; filters apply to these candidates
const DEFAULT_PAGE = 10;
const MAX_PAGE = 100;

const bad = (message: string) => new AppError("invalid_request", message, 400);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

async function readBody(request: Request): Promise<Record<string, unknown>> {
  const raw = await request.arrayBuffer();
  if (raw.byteLength > MAX_BODY_BYTES) throw new AppError("payload_too_large", "Request body too large", 413);
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    throw bad("Body must be JSON");
  }
  if (!isObject(body)) throw bad("Body must be a JSON object");
  return body;
}

// POST /ard/search (ARD v1.0 §5.3.2) over the hub's own skills. `score` is similarity only, as the spec demands: the
// measured gain travels in each result's trust manifest, and never moves the ranking here (unlike the MCP `search`).
// No upstream registries: `auto` and `none` are the same, `referrals` returns none.
export async function ardSearchHandler(request: Request, env: Env): Promise<Response> {
  await rateLimit(request, env);
  const body = await readBody(request);
  const { query, federation = "auto", pageSize = DEFAULT_PAGE, pageToken = "0" } = body;
  if (!isObject(query)) throw bad("query is required");
  if (typeof query.text !== "string" || query.text.trim() === "") throw bad("query.text must be a non-empty string");
  if (!["auto", "referrals", "none"].includes(federation as string)) throw bad("federation must be auto, referrals or none");
  if (!Number.isInteger(pageSize) || (pageSize as number) < 0 || (pageSize as number) > MAX_PAGE) throw bad(`pageSize must be an integer from 0 to ${MAX_PAGE}`);
  if (typeof pageToken !== "string" || !/^\d{1,3}$/.test(pageToken)) throw bad("Invalid pageToken");
  const matches = parseFilter(query.filter);

  const found = await env.VECTORIZE.query(await embed(env, query.text.slice(0, MAX_QUERY_CHARS)), { topK: TOP_K });
  const best = Math.max(0, ...found.matches.map((m) => m.score));
  const relevant = found.matches.filter((m) => m.score > 0 && m.score >= RELEVANCE_FACTOR * best).sort((a, b) => b.score - a.score);
  // D1 is the source of truth: an id the index still holds but the catalog doesn't is dropped here.
  const entries = await skillEntries(env, relevant.map((m) => m.id));
  const hits = relevant.flatMap((m) => {
    const entry = entries.get(m.id);
    return entry && matches(entry) ? [{ entry, score: Math.min(100, Math.round(m.score * 100)) }] : [];
  });

  const start = Number(pageToken);
  const end = start + (pageSize as number);
  const results = hits.slice(start, end).map(({ entry, score }) => {
    const { representativeQueries: _, ...rest } = entry; // indexing data, normally omitted from results
    return { ...rest, score, source: `${env.APP_URL}/ard` };
  });
  return Response.json(
    { results, ...(federation === "referrals" ? { referrals: [] } : {}), ...(results.length > 0 && end < hits.length ? { pageToken: String(end) } : {}) },
    { headers: { ...PUBLIC_HEADERS, "cache-control": "no-store" } },
  );
}

export function exploreHandler(): never {
  throw new AppError("not_implemented", "Explore is not implemented by this registry", 501);
}
