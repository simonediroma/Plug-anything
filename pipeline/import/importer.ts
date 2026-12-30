// Curated import (M13, CR-4): Agent Skills from the repositories in sources.json become folders under
// skills/imported/<owner>/<name>/, opened as ordinary PRs that go through the unchanged pipeline.
// Same rule set as CI and ingest: validateBundle, the license allowlist and M5's license detection.
// Source content is untrusted data: read at a pinned commit, checked against the tree's blob hashes,
// never executed or installed.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { parseFrontmatter } from "../../worker/src/catalog/frontmatter";
import { buildManifest, type BundleFile } from "../../worker/src/catalog/manifest";
import { IMPORTER_LOGIN, type Provenance } from "../../worker/src/catalog/provenance";
import { ID_RE, MAX_BYTES, MAX_FILES, validateBundle } from "../../worker/src/catalog/store";
import { price } from "../../worker/src/lib/llm";
import { estimateCost } from "../../worker/src/tests/budget";
import { detectLicense, LICENSE_FILES, originLicense, readFolder } from "../checks";
import { oneLine } from "../plagiarism";
import type { Github, TreeEntry } from "./github";
import type { Precheck } from "./prechecks";
import type { Source } from "./sources";

export const MAX_PER_RUN = 100; // skills per weekly run (CR-4)
const MAX_PER_PR = 20;
const RECENT_DAYS = 120; // lessons: popularity proxy
const CATALOG_ROOTS = ["skills", "meta-skill"];
const TEST_MODEL = "claude-haiku-5-5"; // wrangler.toml [vars] TEST_MODEL (spike M7-d1)
const TEST_TASKS = 3;
const MONTHLY_CAP_USD = 20; // wrangler.toml [vars] TEST_MONTHLY_CAP_USD

export type Reason = "license" | "duplicate_content" | "name_taken" | "embodied" | "invalid" | "invalid_frontmatter" | "scan";
export type Discard = { repo: string; path: string; reason: Reason; detail: string };
export type ImportedSkill = { id: string; dir: string; repo: string; commit: string; path: string; files: BundleFile[]; costUsd: number };
export type Plan = {
  sources: number;
  candidates: number;
  skipped: string[]; // already in the catalog or in an open import PR
  deferred: number; // left for next week by the per-run cap
  discards: Discard[];
  imported: ImportedSkill[];
  batches: string[][]; // skill folders per PR
  errors: string[]; // sources that could not be read
};
export type Catalog = { ids: Set<string>; names: Set<string>; digests: Set<string> };

const text = (b: Uint8Array) => new TextDecoder().decode(b);
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));
const OPEN_PR_SKILL_RE = /^skills\/imported\/([a-z0-9-]+)\/([a-z0-9-]+)\//;

// What the import must not collide with: every skill in skills/ and meta-skill/ (ids, names, content digests)
// and the folders of the importer's open PRs.
export async function readCatalog(root: string, gh: Github): Promise<Catalog> {
  const catalog: Catalog = { ids: new Set(), names: new Set(), digests: new Set() };
  for (const r of CATALOG_ROOTS) {
    const base = join(root, r);
    if (!existsSync(base)) continue;
    for (const p of readdirSync(base, { recursive: true, encoding: "utf8" })) {
      if (p.split(sep).pop() !== "SKILL.md") continue;
      const dir = join(base, p, "..");
      catalog.ids.add(relative(base, dir).split(sep).join("/"));
      try {
        const name = parseFrontmatter(readFileSync(join(dir, "SKILL.md"), "utf8")).name;
        if (typeof name === "string") catalog.names.add(name);
      } catch {
        // An unparsable SKILL.md fails its own PR check; it holds no name.
      }
      catalog.digests.add((await buildManifest(readFolder(dir).filter((f) => f.path !== "PROVENANCE.json"))).digest);
    }
  }
  for (const file of await gh.openImportPrFiles(IMPORTER_LOGIN)) {
    const m = OPEN_PR_SKILL_RE.exec(file);
    if (m) {
      catalog.ids.add(`imported/${m[1]}/${m[2]}`);
      catalog.names.add(m[2]!);
    }
  }
  return catalog;
}

// Popularity proxy (lessons): sources pushed within 120 days first, then stars + 2×forks. Ranking only orders
// the curated list; it never admits a source.
export function rankSources<T extends { repo: string; stars: number; forks: number; pushedAt: string }>(infos: T[], now: Date): T[] {
  const recent = (t: T) => now.getTime() - Date.parse(t.pushedAt) <= RECENT_DAYS * 86_400_000;
  const score = (t: T) => t.stars + 2 * t.forks;
  return [...infos].sort((a, b) => Number(recent(b)) - Number(recent(a)) || score(b) - score(a) || a.repo.localeCompare(b.repo));
}

// PRs of 10–20 skills (fewer only when fewer than 10 are imported), sizes as even as possible.
export function batchSizes(n: number): number[] {
  const k = Math.ceil(n / MAX_PER_PR);
  return Array.from({ length: k }, (_, i) => Math.floor(n / k) + (i < n % k ? 1 : 0));
}

const gitBlobSha = (b: Uint8Array) => createHash("sha1").update(`blob ${b.byteLength}\0`).update(b).digest("hex");

function withLicense(md: string, spdx: string): string {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(\r?\n|$)/.exec(md)!; // parseFrontmatter already accepted it
  const at = m[0].length - m[2]!.length - 3;
  return `${md.slice(0, at)}license: ${spdx}${m[0].includes("\r\n") ? "\r\n" : "\n"}${md.slice(at)}`;
}

// Upper bound per skill (USD): the measured test as M7 estimates it, plus the PR scan (Haiku pass + ≤ 5 Brave queries).
function costOf(files: BundleFile[]): number {
  const chars = files.reduce((n, f) => n + f.bytes.byteLength, 0);
  const p = price("anthropic", TEST_MODEL);
  const scan = ((Math.ceil(chars / 4) + 3000) * p.input + 2000 * p.output) / 1_000_000 + 5 * 0.005;
  return estimateCost(TEST_MODEL, chars, TEST_TASKS) + scan;
}

type Candidate = { repo: string; commit: string; dir: string; entries: TreeEntry[] };

// One candidate → an imported skill, a skip (already held), or a discard with its reason.
async function convert(
  c: Candidate,
  spdx: string | null,
  licenseText: string | undefined,
  gh: Github,
  catalog: Catalog,
  precheck: Precheck,
): Promise<ImportedSkill | Discard | { skipped: string }> {
  const discard = (reason: Reason, detail: string): Discard => ({ repo: c.repo, path: c.dir, reason, detail });
  const prefix = c.dir ? `${c.dir}/` : "";

  const odd = c.entries.find((e) => e.mode === "120000" || e.mode === "160000" || (e.type !== "blob" && e.type !== "tree"));
  if (odd) return discard("invalid", `${odd.path}: ${odd.mode === "120000" ? "symlinks" : "submodules"} are not allowed`);
  const blobs = c.entries.filter((e) => e.type === "blob");
  if (blobs.length > MAX_FILES) return discard("invalid", `a skill may have at most ${MAX_FILES} files`);
  if (blobs.reduce((n, e) => n + (e.size ?? 0), 0) > MAX_BYTES) return discard("invalid", "a skill may total at most 16 MiB");

  const files: BundleFile[] = [];
  for (const e of blobs) {
    const bytes = await gh.raw(c.repo, c.commit, e.path);
    if (!bytes || bytes.byteLength !== e.size || gitBlobSha(bytes) !== e.sha) return discard("invalid", `${e.path}: bytes do not match the tree at ${c.commit}`);
    files.push({ path: e.path.slice(prefix.length), bytes });
  }
  const skillMd = files.find((f) => f.path === "SKILL.md")!;
  let frontmatter: Record<string, unknown>;
  try {
    frontmatter = parseFrontmatter(text(skillMd.bytes));
  } catch (err) {
    return discard("invalid", message(err));
  }
  const owner = c.repo.split("/")[0]!.toLowerCase();
  const id = `imported/${owner}/${String(frontmatter.name)}`;
  if (typeof frontmatter.name !== "string" || !ID_RE.test(id)) return discard("invalid", `name ${JSON.stringify(frontmatter.name)} is not a valid skill name`);
  if (catalog.ids.has(id)) return { skipped: id };

  if (!spdx || licenseText === undefined) return discard("license", `${c.repo}@${c.commit}: no LICENSE with an allowed license`);
  const own = files.filter((f) => LICENSE_FILES.includes(f.path));
  const conflict = own.find((f) => detectLicense(text(f.bytes)) !== spdx);
  if (conflict) return discard("license", `${conflict.path} is not the origin's ${spdx}`);
  if (frontmatter.license === undefined) skillMd.bytes = new TextEncoder().encode(withLicense(text(skillMd.bytes), spdx));
  else if (frontmatter.license !== spdx) return discard("license", `SKILL.md license ${JSON.stringify(frontmatter.license)} differs from the origin's ${spdx}`);
  // Attribution: the origin's license text (with its copyright notice) travels with the skill.
  if (own.length === 0) files.push({ path: "LICENSE", bytes: new TextEncoder().encode(licenseText) });

  let meta;
  try {
    meta = validateBundle({ id, files });
  } catch (err) {
    return discard("invalid", message(err));
  }
  if (meta.embodied || files.some((f) => f.path === "references/embodied.md")) return discard("embodied", "embodied skills need a human review");
  const { digest } = await buildManifest(files);
  if (catalog.digests.has(digest)) return discard("duplicate_content", `same content as a skill already in the catalog (${digest})`);
  if (catalog.names.has(meta.name)) return discard("name_taken", `name "${meta.name}" is already used`);

  const provenance: Provenance = {
    onBehalfOf: IMPORTER_LOGIN,
    createdByAgent: "importer",
    sources: [`https://github.com/${c.repo}/tree/${c.commit}${c.dir ? `/${c.dir}` : ""}`],
    origin: { repo: c.repo, commit: c.commit },
  };
  const costUsd = costOf(files);
  files.push({ path: "PROVENANCE.json", bytes: new TextEncoder().encode(`${JSON.stringify(provenance, null, 2)}\n`) });
  // The PR checks, on the folder as it will land; last, as they are the slowest.
  const failed = precheck(meta.name, files);
  if (failed) return discard(failed.reason, failed.detail);

  catalog.ids.add(id);
  catalog.names.add(meta.name);
  catalog.digests.add(digest);
  return { id, dir: `skills/${id}`, repo: c.repo, commit: c.commit, path: c.dir, files, costUsd };
}

// Skill folders of one source: every SKILL.md below its subdirectory; a nested skill is its own candidate.
function candidates(source: Source, commit: string, tree: TreeEntry[]): Candidate[] {
  const below = source.path ? `${source.path}/` : "";
  const dirs = tree
    .filter((e) => e.type === "blob" && (e.path === "SKILL.md" || e.path.endsWith("/SKILL.md")) && e.path.startsWith(below))
    .map((e) => e.path.slice(0, -"SKILL.md".length).replace(/\/$/, ""))
    .sort();
  const inside = (path: string, dir: string) => dir === "" || path.startsWith(`${dir}/`);
  return dirs.map((dir) => ({
    repo: source.repo,
    commit,
    dir,
    entries: tree.filter((e) => inside(e.path, dir) && !dirs.some((d) => d !== dir && d.length > dir.length && inside(d, dir) && inside(e.path, d))),
  }));
}

export async function planImport(opts: { sources: Source[]; gh: Github; catalog: Catalog; now: Date; max?: number; precheck: Precheck }): Promise<Plan> {
  const { gh, catalog } = opts;
  const max = opts.max ?? MAX_PER_RUN;
  const plan: Plan = { sources: opts.sources.length, candidates: 0, skipped: [], deferred: 0, discards: [], imported: [], batches: [], errors: [] };

  const infos = [];
  for (const source of opts.sources) {
    try {
      infos.push({ ...(await gh.repo(source.repo)), source });
    } catch (err) {
      plan.errors.push(`${source.repo}: ${message(err)}`);
    }
  }
  for (const info of rankSources(infos, opts.now)) {
    const { repo } = info.source;
    let list: Candidate[];
    try {
      const commit = await gh.head(repo, info.defaultBranch);
      list = candidates(info.source, commit, await gh.tree(repo, commit));
    } catch (err) {
      plan.errors.push(`${repo}: ${message(err)}`);
      continue;
    }
    if (list.length === 0) continue;
    if (plan.imported.length >= max) {
      plan.candidates += list.length;
      plan.deferred += list.length;
      continue;
    }
    // One license per source, read at the pinned commit with M5's detection.
    const licenseText = await originLicense(repo, list[0]!.commit, gh.fetch);
    const spdx = licenseText === undefined ? null : detectLicense(licenseText);
    for (const c of list) {
      plan.candidates++;
      if (plan.imported.length >= max) {
        plan.deferred++;
        continue;
      }
      const r = await convert(c, spdx, licenseText, gh, catalog, opts.precheck);
      if ("skipped" in r) plan.skipped.push(r.skipped);
      else if ("reason" in r) plan.discards.push(r);
      else plan.imported.push(r);
    }
  }
  let at = 0;
  plan.batches = batchSizes(plan.imported.length).map((n) => plan.imported.slice(at, (at += n)).map((s) => s.dir));
  return plan;
}

// Where each file of a skill folder goes; refuses a path outside the folder.
export function folderWrites(target: string, files: BundleFile[]): { path: string; bytes: Uint8Array }[] {
  return files.map((f) => {
    const path = resolve(target, f.path);
    if (!path.startsWith(resolve(target) + sep)) throw new Error(`${target}: ${f.path} is outside the skill folder`);
    return { path, bytes: f.bytes };
  });
}

// Writes every imported folder; refuses (before writing anything) a folder that exists or a path outside it.
export function writePlan(root: string, plan: Plan): void {
  const base = resolve(root, "skills/imported");
  const writes: { path: string; bytes: Uint8Array }[] = [];
  for (const s of plan.imported) {
    const target = resolve(root, s.dir);
    if (!target.startsWith(base + sep)) throw new Error(`${s.dir} is outside skills/imported/`);
    if (existsSync(target)) throw new Error(`${s.dir} already exists`);
    writes.push(...folderWrites(target, s.files));
  }
  for (const w of writes) {
    mkdirSync(dirname(w.path), { recursive: true });
    writeFileSync(w.path, w.bytes, { flag: "wx" });
  }
}

const usd = (n: number) => `$${n.toFixed(2)}`;
// Source-derived text (tree paths, frontmatter values) as one inline code span: no new lines, so it never starts
// a workflow command in the log, and no markup in the job summary or PR body.
const code = (s: string) => `\`${oneLine(s, 300).replace(/`/g, "'")}\``;

export function summary(plan: Plan): string {
  if (plan.sources === 0) return "## Curated import\n\nNo sources in pipeline/import/sources.json: nothing to import.\n";
  const byReason = new Map<string, number>();
  for (const d of plan.discards) byReason.set(d.reason, (byReason.get(d.reason) ?? 0) + 1);
  const cost = plan.imported.reduce((n, s) => n + s.costUsd, 0);
  const lines = [
    "## Curated import",
    "",
    `Sources: ${plan.sources} · Candidates found: ${plan.candidates} · Imported: ${plan.imported.length} · Already held: ${plan.skipped.length} · Deferred by the cap: ${plan.deferred}`,
    "",
    `Estimated scan + test cost: ${usd(cost)} (upper bound) against the ${usd(MONTHLY_CAP_USD)} monthly test cap; tests over the cap wait for next month.`,
    "",
    "| Discarded | Count |",
    "| --- | --- |",
    ...[...byReason].map(([r, n]) => `| ${r} | ${n} |`),
    "",
    ...plan.batches.map((b, i) => `- PR ${i + 1}: ${b.length} skill${b.length === 1 ? "" : "s"}`),
  ];
  if (plan.discards.length) lines.push("", "### Discarded", "", ...plan.discards.map((d) => `- ${code(`${d.repo}/${d.path}`)}: ${d.reason} — ${code(d.detail)}`));
  if (plan.errors.length) lines.push("", "### Sources not read", "", ...plan.errors.map((e) => `- ${code(e)}`));
  return `${lines.join("\n")}\n`;
}

// PR body for one batch: what was imported and from where (the origin license is verified again by the pipeline).
export function prBody(plan: Plan, batch: number): string {
  const skills = plan.imported.filter((s) => plan.batches[batch]!.includes(s.dir));
  return [
    `Curated import (M13), batch ${batch + 1} of ${plan.batches.length}: ${skills.length} skill(s) from pipeline/import/sources.json.`,
    "",
    ...skills.map((s) => `- \`${s.dir}\` ← ${code(`https://github.com/${s.repo}/tree/${s.commit}${s.path ? `/${s.path}` : ""}`)}`),
    "",
    "Auto-merged only when `skills` and `PR scan` are green. Imported skills are tested on the project key within the monthly cap.",
    "",
  ].join("\n");
}
