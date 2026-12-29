import { cachedJson, PUBLIC_HEADERS, rateLimit } from "../registry/cache";
import { skillEntries, type ArdEntry } from "./entries";
import { isScalar, parseFilter, publisherOf, termNodes } from "./filter";
import { bad, isObject, readBody, relevantEntries } from "./search";

// ARD v1.0's two optional registry endpoints (M30), over the same skills as POST /ard/search.
type Listed = { entry: ArdEntry; createdAt: string };
type Test = (l: Listed) => boolean;

const DEFAULT_PAGE = 20;
const MAX_PAGE = 100;
const MAX_FILTER_CHARS = 2000;
const MAX_FACETS = 10;
const DEFAULT_BUCKETS = 20;
const MAX_BUCKETS = 100;

// Every skill, cached as one body until the catalog changes: requests filter it in memory, so no
// request-derived text ever becomes a cache key.
async function allEntries(request: Request, env: Env): Promise<Listed[]> {
  const res = await cachedJson(request, env, "ard-entries", async () => {
    const entries = await skillEntries(env);
    const { results } = await env.DB.prepare("SELECT id, created_at FROM skills").all<{ id: string; created_at: string }>();
    const created = new Map(results.map((r) => [r.id, r.created_at]));
    return [...entries].map(([id, entry]) => ({ entry, createdAt: created.get(id) ?? "" }));
  });
  return res.json<Listed[]>();
}

const time = (field: string, value: string): number => {
  const t = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:\d{2})?)?$/.test(value) ? Date.parse(value) : NaN;
  if (Number.isNaN(t)) throw bad(`${field} takes an ISO 8601 timestamp`);
  return t;
};

// ARD Appendix A: `field = 'a,b' AND field > 'date'`. The appendix gives no grammar for operators; its example uses `>`
// for dates, so `=` and `>` both mean "after" there, and the other fields take `=`. Quotes are optional.
export function parseExpression(filter: string | null): Test {
  if (filter === null || filter.trim() === "") return () => true;
  if (filter.length > MAX_FILTER_CHARS) throw bad("filter too long");
  const tests: Test[] = [];
  const term = /\s*(\w+)\s*([=>])\s*(?:'([^']*)'|"([^"]*)"|([^\s'"]+))\s*(?:$|(?<=\s)AND(?=\s+\S))/iy;
  while (term.lastIndex < filter.length) {
    const m = term.exec(filter);
    if (!m) throw bad("Invalid filter: use field = 'value' joined by AND");
    const field = m[1]!;
    const value = (m[3] ?? m[4] ?? m[5])!;
    if (field === "createdAfter" || field === "updatedAfter") {
      const after = time(field, value);
      tests.push((l) => Date.parse(field === "createdAfter" ? l.createdAt : String(l.entry.updatedAt)) > after);
      continue;
    }
    if (m[2] !== "=") throw bad(`${field} takes =`);
    const values = value.split(",").map((v) => v.trim()).filter(Boolean);
    if (values.length === 0) throw bad(`${field} needs a value`);
    if (field === "displayName") tests.push((l) => String(l.entry.displayName).toLowerCase() === value.trim().toLowerCase());
    else if (field === "type") tests.push((l) => values.includes(l.entry.type));
    else if (field === "publisherId") tests.push((l) => values.includes(publisherOf(l.entry)));
    else throw bad("Unknown filter field: use displayName, type, publisherId, createdAfter or updatedAfter");
  }
  return (l) => tests.every((t) => t(l));
}

// The spec's text writes `name, created_at DESC`, its OpenAPI file `displayName`, `updatedAt DESC`: both are read.
const ORDER: Record<string, (l: Listed) => string> = {
  identifier: (l) => l.entry.identifier,
  type: (l) => l.entry.type,
  displayName: (l) => String(l.entry.displayName),
  updatedAt: (l) => String(l.entry.updatedAt),
  createdAt: (l) => l.createdAt,
};
const ALIASES: Record<string, string> = { name: "displayName", updated_at: "updatedAt", created_at: "createdAt" };
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

function parseOrder(orderBy: string | null): (a: Listed, b: Listed) => number {
  const keys = (orderBy?.trim() ? orderBy.split(",", 6) : []).map((part) => {
    const m = /^\s*(\w+)(?:\s+(asc|desc))?\s*$/i.exec(part);
    const field = m ? (Object.hasOwn(ALIASES, m[1]!) ? ALIASES[m[1]!]! : m[1]!) : "";
    if (!Object.hasOwn(ORDER, field)) throw bad("Invalid orderBy: use displayName, type, identifier, createdAt or updatedAt, then ASC or DESC");
    return { get: ORDER[field]!, sign: m![2]?.toLowerCase() === "desc" ? -1 : 1 };
  });
  // The identifier breaks ties, so pages never overlap.
  return (a, b) => keys.reduce((r, k) => r || k.sign * compare(k.get(a), k.get(b)), 0) || compare(a.entry.identifier, b.entry.identifier);
}

const integer = (name: string, value: unknown, min: number, max: number): number => {
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) throw bad(`${name} must be an integer from ${min} to ${max}`);
  return value as number;
};

// GET /ard/agents (§5.3.4): deterministic listing, never ranked by relevance.
export async function listHandler(request: Request, env: Env): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const matches = parseExpression(params.get("filter"));
  const order = parseOrder(params.get("orderBy"));
  const size = params.get("pageSize");
  const pageSize = size === null ? DEFAULT_PAGE : integer("pageSize", /^\d+$/.test(size) ? Number(size) : NaN, 1, MAX_PAGE);
  const token = params.get("pageToken") ?? "0";
  if (!/^\d{1,7}$/.test(token)) throw bad("Invalid pageToken");

  const found = (await allEntries(request, env)).filter(matches).sort(order);
  const start = Number(token);
  const end = start + pageSize;
  return Response.json(
    { items: found.slice(start, end).map((l) => l.entry), total: found.length, ...(end < found.length ? { pageToken: String(end) } : {}) },
    { headers: PUBLIC_HEADERS },
  );
}

type Facet = { field: string; nodes: (e: ArdEntry) => unknown[]; limit: number; minCount: number };

function parseFacets(resultType: unknown): Facet[] {
  const facets = isObject(resultType) ? resultType.facets : undefined;
  if (!Array.isArray(facets) || facets.length === 0 || facets.length > MAX_FACETS) throw bad(`resultType.facets must list 1 to ${MAX_FACETS} facets`);
  const out = facets.map((f: unknown): Facet => {
    if (!isObject(f) || typeof f.field !== "string") throw bad("Each facet needs a field");
    const { field, limit = DEFAULT_BUCKETS, minCount = 1 } = f;
    return { field, nodes: termNodes(field), limit: integer("limit", limit, 1, MAX_BUCKETS), minCount: integer("minCount", minCount, 1, Number.MAX_SAFE_INTEGER) };
  });
  if (new Set(out.map((f) => f.field)).size !== out.length) throw bad("Each facet field may appear once");
  return out;
}

// Buckets by count, then value. An entry counts once per value; `otherCount` is the entries in the buckets cut by `limit`.
function countFacet(entries: ArdEntry[], { nodes, limit, minCount }: Facet) {
  const buckets = new Map<string, Set<ArdEntry>>();
  for (const e of entries)
    for (const n of nodes(e)) {
      if (!isScalar(n) || n === null) continue;
      const value = String(n);
      const members = buckets.get(value) ?? new Set();
      buckets.set(value, members.add(e));
    }
  const sorted = [...buckets].filter(([, m]) => m.size >= minCount).sort(([a, x], [b, y]) => y.size - x.size || compare(a, b));
  const cut = new Set(sorted.slice(limit).flatMap(([, m]) => [...m]));
  return { buckets: sorted.slice(0, limit).map(([value, m]) => ({ value, count: m.size })), ...(cut.size ? { otherCount: cut.size } : {}) };
}

// POST /ard/explore (§5.3.3): counts over the set Search matches, or over the whole catalog without `query.text`.
export async function exploreHandler(request: Request, env: Env): Promise<Response> {
  await rateLimit(request, env);
  const { query = {}, resultType } = await readBody(request);
  if (!isObject(query)) throw bad("query must be an object");
  const { text } = query;
  if (text !== undefined && (typeof text !== "string" || text.trim() === "")) throw bad("query.text must be a non-empty string");
  const matches = parseFilter(query.filter);
  const facets = parseFacets(resultType);
  const entries = (text === undefined ? await allEntries(request, env) : await relevantEntries(env, text as string)).map((h) => h.entry).filter(matches);
  return Response.json(
    { resultType: "facets", facets: Object.fromEntries(facets.map((f) => [f.field, countFacet(entries, f)])) },
    { headers: { ...PUBLIC_HEADERS, "cache-control": "no-store" } },
  );
}
