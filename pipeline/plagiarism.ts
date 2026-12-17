// Plagiarism check (spike M6): winnowing fingerprints of the skill's prose against a source's text.
// Skill files and fetched pages are data only: never executed, never followed beyond the cited URL.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, sep } from "node:path";
import { parseProvenance } from "../worker/src/catalog/provenance";
import { config, type PlagiarismConfig } from "./config";

export type Comparison = { sharedRatio: number; longRun: boolean };
export type Findings = { errors: string[]; warnings: string[] };
type Limits = typeof config.sources;

// 53-bit string hash (cyrb53): collisions are negligible at skill and page sizes.
function hash(s: string): number {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

// Lowercase, accents and punctuation removed, single spaces.
export function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function winnow(text: string, k: number, window: number): Set<number> {
  const grams: number[] = [];
  for (let i = 0; i + k <= text.length; i++) grams.push(hash(text.slice(i, i + k)));
  const out = new Set<number>();
  if (grams.length > 0 && grams.length < window) out.add(Math.min(...grams));
  for (let i = 0; i + window <= grams.length; i++) {
    let min = grams[i]!;
    for (let j = i + 1; j < i + window; j++) if (grams[j]! <= min) min = grams[j]!;
    out.add(min);
  }
  return out;
}

function shingles(words: string[], n: number): Set<number> {
  const out = new Set<number>();
  for (let i = 0; i + n <= words.length; i++) out.add(hash(words.slice(i, i + n).join(" ")));
  return out;
}

export function compare(skillText: string, sourceText: string, cfg: PlagiarismConfig): Comparison {
  const skill = normalize(skillText);
  const source = normalize(sourceText);
  const mine = winnow(skill, cfg.k, cfg.window);
  if (mine.size === 0) return { sharedRatio: 0, longRun: false };
  const theirs = winnow(source, cfg.k, cfg.window);
  let shared = 0;
  for (const h of mine) if (theirs.has(h)) shared++;
  const sourceRuns = shingles(source.split(" "), cfg.maxRunWords);
  const longRun = [...shingles(skill.split(" "), cfg.maxRunWords)].some((h) => sourceRuns.has(h));
  return { sharedRatio: shared / mine.size, longRun };
}

// Frontmatter and fenced code are not prose: commands and metadata are expected to repeat.
export function stripMarkdown(md: string): string {
  return md
    .replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---\r?\n/, "")
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[^\n]*$|(?![\s\S]))/gm, "");
}

// Prose files of a skill folder; LICENSE texts, scripts/ and PROVENANCE.json are excluded.
export function readSkillText(dir: string): string {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .map((p) => p.split(sep).join("/"))
    .filter((p) => /\.(md|markdown|txt)$/i.test(p) && !/^license/i.test(basename(p)) && !p.startsWith("scripts/"))
    .filter((p) => statSync(join(dir, p)).isFile())
    .sort()
    .map((p) => stripMarkdown(readFileSync(join(dir, p), "utf8")))
    .join("\n\n");
}

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", middot: "·",
  mdash: "—", ndash: "–", hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
};

export function htmlToText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] !== "#") return ENTITIES[e.toLowerCase()] ?? m;
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    })
    .replace(/\s+/g, " ")
    .trim();
}

const TEXT_TYPE = /^(text\/(html|plain|markdown)|application\/xhtml\+xml)\b/i;

// One line, bounded: messages end up in CI logs and the job summary.
export function oneLine(s: string, max = 200): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

async function readCapped(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value.subarray(0, maxBytes - size));
    size += Math.min(value.byteLength, maxBytes - size);
  }
  await reader.cancel().catch(() => {});
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

// Fetches one URL as text: 10 s timeout, 2 MiB cap, text/HTML only. Failures are warnings.
export async function fetchSource(url: string, fetchFn: typeof fetch, limits: Limits = config.sources): Promise<{ text: string } | { warning: string }> {
  try {
    const res = await fetchFn(url, {
      signal: AbortSignal.timeout(limits.timeoutMs),
      headers: { accept: "text/html, text/plain;q=0.9, text/markdown;q=0.9" },
    });
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return { warning: `HTTP ${res.status}` };
    }
    const type = res.headers.get("content-type") ?? "";
    if (!TEXT_TYPE.test(type)) {
      await res.body?.cancel().catch(() => {});
      return { warning: `not text or HTML (${oneLine(type, 60) || "no content-type"})` };
    }
    const body = await readCapped(res, limits.maxBytes);
    return { text: /html/i.test(type) ? htmlToText(body) : body.trim() };
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    if (name === "TimeoutError" || name === "AbortError") return { warning: `timed out after ${limits.timeoutMs / 1000} s` };
    return { warning: `unreachable (${oneLine(err instanceof Error ? err.message : String(err), 120)})` };
  }
}

// null when the source passes; otherwise the PR report line.
export function verdict(url: string, r: Comparison, cfg: PlagiarismConfig): string | null {
  const reasons: string[] = [];
  if (r.sharedRatio > cfg.maxSharedRatio) reasons.push(`shares ${Math.round(r.sharedRatio * 100)}% of its fingerprints`);
  if (r.longRun) reasons.push(`has a run of ≥ ${cfg.maxRunWords} identical words`);
  if (!reasons.length) return null;
  return `plagiarism: ${reasons.join(" and ")} with ${url} (max ${Math.round(cfg.maxSharedRatio * 100)}% shared)`;
}

export async function checkCitedSources(skillText: string, urls: string[], opts: { fetch?: typeof fetch } = {}): Promise<Findings> {
  const errors: string[] = [];
  const warnings: string[] = [];
  for (const url of new Set(urls)) {
    const page = await fetchSource(url, opts.fetch ?? fetch);
    if ("warning" in page) {
      warnings.push(`source ${url} skipped: ${page.warning}`);
      continue;
    }
    const v = verdict(url, compare(skillText, page.text, config.plagiarism), config.plagiarism);
    if (v) errors.push(v);
  }
  return { errors, warnings };
}

// What to check a skill against, from PROVENANCE.json. A conversion is a licensed copy of its
// origin repo (license verified by the M5 checks), so URLs inside that repo are not checked.
export function plagiarismTargets(dir: string): { sources: string[]; ignorePrefixes: string[] } | null {
  let prov;
  try {
    prov = parseProvenance(JSON.parse(readFileSync(join(dir, "PROVENANCE.json"), "utf8")));
  } catch {
    return null;
  }
  if (!prov.origin) return { sources: prov.sources, ignorePrefixes: [] };
  const repo = prov.origin.repo;
  const ignorePrefixes = [`https://github.com/${repo}/`, `https://raw.githubusercontent.com/${repo}/`];
  const inOrigin = (u: string) => u === `https://github.com/${repo}` || ignorePrefixes.some((p) => u.startsWith(p));
  return { sources: prov.sources.filter((u) => !inOrigin(u)), ignorePrefixes };
}
