// M29 (CR-10): finds skills hosted elsewhere through public ARD finders (`POST /search`, ARD v1.0) and pins them for
// measurement. Everything read is data: nothing is executed, installed or written outside config/external-skills.json.
import { createHash } from "node:crypto";
import { parseSkillMd } from "../../worker/src/catalog/frontmatter";
import { isExternalSkill, rawUrl, type ExternalFile, type ExternalSkill } from "../../worker/src/external/list";
import { jcs } from "../../worker/src/hub/ard/jcs";
import { linkedReferences } from "../../worker/src/tests/context";
import { detectLicense, originLicense } from "../checks";

export type Config = {
  limit: number;
  perRepo: number;
  minScore: number;
  finders: { name: string; url: string }[];
  queries: string[];
  exclude: Record<string, string>; // identifier or owner/repo → reason, the owner's review
};
type Found = { identifier: string; repo: string; commit: string; dir: string; finder: string; score: number };
export type Discovery = { skills: ExternalSkill[]; skipped: { identifier: string; reason: string }[]; errors: string[] };

const SKILL_TYPE = "application/agent-skills+md";
const sha256 = (b: Uint8Array | string) => createHash("sha256").update(b).digest("hex");
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

// Only a GitHub folder pinned to a commit can be measured reproducibly; anything else is skipped with the reason.
export function parseSource(url: unknown): Pick<Found, "repo" | "commit" | "dir"> | null {
  const m = typeof url === "string" ? /^https:\/\/github\.com\/([A-Za-z0-9-]+\/[A-Za-z0-9._-]+)\/tree\/([0-9a-f]{40})\/([^?#]+?)\/?$/.exec(url) : null;
  try {
    return m ? { repo: m[1]!, commit: m[2]!, dir: decodeURIComponent(m[3]!) } : null;
  } catch {
    return null;
  }
}

export const versionOfFiles = (files: ExternalFile[]): string => `sha256:${sha256(jcs(files))}`;

async function search(config: Config, fetchFn: typeof fetch, out: Discovery): Promise<Found[]> {
  const best = new Map<string, Found>();
  const skipped = new Map<string, string>();
  const calls = config.finders.flatMap((finder) => config.queries.map((text) => ({ finder, text })));
  const replies = await Promise.all(
    calls.map(async ({ finder, text }) => {
      try {
        const res = await fetchFn(finder.url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ query: { text, filter: { type: [SKILL_TYPE] } }, pageSize: 20 }),
          signal: AbortSignal.timeout(30_000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const { results } = (await res.json()) as { results?: unknown };
        if (!Array.isArray(results)) throw new Error("no results array");
        return { finder: finder.name, results: results as Record<string, unknown>[] };
      } catch (e) {
        out.errors.push(`${finder.name}, "${text}": ${errorText(e)}`);
        return null;
      }
    }),
  );
  for (const reply of replies) {
    for (const r of reply?.results ?? []) {
      const { identifier, type, score } = r;
      if (typeof identifier !== "string" || type !== SKILL_TYPE || typeof score !== "number" || score < config.minScore) continue;
      const source = parseSource(r.url);
      if (!source) skipped.set(identifier, "no GitHub folder at a pinned commit");
      else if (score > (best.get(identifier)?.score ?? -1)) best.set(identifier, { identifier, ...source, finder: reply!.finder, score });
    }
  }
  for (const [identifier, reason] of skipped) if (!best.has(identifier)) out.skipped.push({ identifier, reason });
  // Relevance as the finder scored it, then a stable order.
  return [...best.values()].sort((a, b) => b.score - a.score || (a.identifier < b.identifier ? -1 : 1));
}

async function pin(found: Found, fetchFn: typeof fetch): Promise<ExternalSkill> {
  const read = async (path: string) => {
    const res = await fetchFn(rawUrl(found, path), { signal: AbortSignal.timeout(30_000) });
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  };
  const bytes = await read("SKILL.md");
  if (!bytes) throw new Error("SKILL.md not found");
  const text = new TextDecoder().decode(bytes);
  const meta = parseSkillMd(text);
  const files: ExternalFile[] = [{ path: "SKILL.md", sha256: sha256(bytes), size: bytes.length }];
  // A missing link is left out: the run then reports the file as missing, like for our own skills.
  for (const path of linkedReferences(text)) {
    const ref = await read(path);
    if (ref) files.push({ path, sha256: sha256(ref), size: ref.length });
  }
  const licenseText = await originLicense(found.repo, found.commit, fetchFn);
  const { score: _, ...source } = found;
  const skill: ExternalSkill = {
    id: `${found.repo}/${found.dir}`,
    ...source,
    name: meta.name,
    description: meta.description,
    license: licenseText === undefined ? null : detectLicense(licenseText),
    version: versionOfFiles(files),
    files,
  };
  if (!isExternalSkill(skill)) throw new Error("unsupported path or file");
  return skill;
}

export async function discover(config: Config, fetchFn: typeof fetch): Promise<Discovery> {
  const out: Discovery = { skills: [], skipped: [], errors: [] };
  const perRepo = new Map<string, number>();
  const versions = new Set<string>();
  for (const found of await search(config, fetchFn, out)) {
    if (out.skills.length >= config.limit) break;
    const skip = (reason: string) => out.skipped.push({ identifier: found.identifier, reason });
    const excluded = config.exclude[found.identifier] ?? config.exclude[found.repo];
    if (excluded !== undefined) {
      skip(`excluded: ${excluded}`);
      continue;
    }
    if ((perRepo.get(found.repo) ?? 0) >= config.perRepo) {
      skip(`more than ${config.perRepo} skills from ${found.repo}`);
      continue;
    }
    try {
      const skill = await pin(found, fetchFn);
      if (versions.has(skill.version)) {
        skip("same content as another skill in the list");
        continue;
      }
      versions.add(skill.version);
      perRepo.set(found.repo, (perRepo.get(found.repo) ?? 0) + 1);
      out.skills.push(skill);
    } catch (e) {
      skip(errorText(e));
    }
  }
  out.skills.sort((a, b) => (a.id < b.id ? -1 : 1));
  return out;
}
