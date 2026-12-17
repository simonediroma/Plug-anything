// Web plagiarism check (spike M6): the skill's most distinctive sentences on Brave Search,
// each hit re-checked with the same winnowing. Pages are fetched once, never crawled further.
import { config } from "./config";
import { compare, fetchSource, normalize, oneLine, verdict } from "./plagiarism";

export type WebFindings = { errors: string[]; warnings: string[]; notices: string[]; queries: number };
export type WebOptions = {
  key: string | undefined;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  cited?: string[]; // already checked as cited sources
  ignorePrefixes?: string[]; // the hub itself and this repo: a skill update matches its published version
};

const BRAVE = "https://api.search.brave.com/res/v1/web/search";
const MIN_WORDS = 8;

// Quoted phrase queries: sentences with the most distinct long words, in text order on ties.
export function distinctiveSentences(text: string, n: number, maxWords: number): string[] {
  const sentences = text
    .split(/\n\s*\n/)
    .filter((p) => !/^\s*#/.test(p))
    .flatMap((p) => p.replace(/\s+/g, " ").split(/(?<=[.!?])\s+/))
    .map((s) => s.replace(/https?:\/\/\S+/g, " ").replace(/[`*_[\]()<>"#|]/g, " ").replace(/^\s*[-+>\d.]+\s/, " "))
    .map((s) => s.split(/\s+/).filter(Boolean))
    .filter((words) => words.length >= MIN_WORDS);
  const scored = sentences.map((words, i) => ({
    words,
    i,
    score: new Set(normalize(words.join(" ")).split(" ").filter((w) => w.length >= 6)).size,
  }));
  scored.sort((a, b) => b.score - a.score || a.i - b.i);
  const out = new Set<string>();
  for (const s of scored) {
    if (out.size >= n) break;
    out.add(`"${s.words.slice(0, maxWords).join(" ")}"`);
  }
  return [...out];
}

export async function braveSearch(query: string, opts: { key: string; fetch: typeof fetch; count: number }): Promise<string[]> {
  const url = `${BRAVE}?${new URLSearchParams({ q: query, count: String(opts.count) })}`;
  const res = await opts.fetch(url, {
    signal: AbortSignal.timeout(config.sources.timeoutMs),
    headers: { accept: "application/json", "x-subscription-token": opts.key },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as { web?: { results?: { url?: unknown }[] } };
  return (body.web?.results ?? [])
    .map((r) => r.url)
    .filter((u): u is string => typeof u === "string" && /^https?:\/\//i.test(u));
}

export async function checkWeb(text: string, opts: WebOptions): Promise<WebFindings> {
  const found: WebFindings = { errors: [], warnings: [], notices: [], queries: 0 };
  if (!opts.key) {
    found.notices.push("web check skipped: BRAVE_SEARCH_API_KEY not set");
    return found;
  }
  const fetchFn = opts.fetch ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const seen = new Set(opts.cited ?? []);
  const ignored = (u: string) => (opts.ignorePrefixes ?? []).some((p) => p && u.startsWith(p));

  for (const query of distinctiveSentences(text, config.web.queries, config.web.maxQueryWords)) {
    if (found.queries > 0) await sleep(config.web.delayMs);
    found.queries++;
    let hits: string[];
    try {
      hits = await braveSearch(query, { key: opts.key, fetch: fetchFn, count: config.web.resultsPerQuery });
    } catch (err) {
      found.warnings.push(`Brave Search failed: ${oneLine(err instanceof Error ? err.message : String(err), 120)}`);
      continue;
    }
    for (const url of hits) {
      if (seen.has(url) || ignored(url)) continue;
      seen.add(url);
      const page = await fetchSource(url, fetchFn);
      if ("warning" in page) continue; // a search hit we cannot read is not worth a warning
      const v = verdict(url, compare(text, page.text, config.plagiarism), config.plagiarism);
      if (v) found.errors.push(v.replace(/^plagiarism:/, "plagiarism (web):"));
    }
  }
  return found;
}
