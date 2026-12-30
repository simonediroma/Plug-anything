// PR checks for one skill folder. Skill files are only read, never executed.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { parseFrontmatter } from "../worker/src/catalog/frontmatter";
import { parseProvenance } from "../worker/src/catalog/provenance";
import { validateBundle } from "../worker/src/catalog/store";
import { scenariosFromEvals } from "../worker/src/tests/behaviour/scenario";
import { benchmarkRef, latestApproved, parseSuite, suiteDigest, type Suite } from "../worker/src/tests/suites/parse";

const CATALOG_ROOTS = ["skills", "meta-skill"];

export type CheckOptions = { author?: string; fetch?: typeof fetch };

export const LICENSE_FILES = ["LICENSE", "LICENSE.md", "LICENSE.txt"];

// Embodied convention (docs/site/extensions.md, io.pluganything/embodied).
const EMBODIED_MD = "references/embodied.md";
const EMBODIED_SECTIONS = ["Goal", "Physical principles", "Calibration", "Stop signals", "Safety"];
const DISCLAIMER = "knowledge, not robot control";

// skills/cooking/fry-an-egg → cooking/fry-an-egg; meta-skill/create-a-skill → create-a-skill
export function skillIdOf(dir: string): string {
  const parts = dir.split(/[\\/]/).filter(Boolean);
  return parts.slice(Math.max(...CATALOG_ROOTS.map((r) => parts.lastIndexOf(r))) + 1).join("/");
}

export function readFolder(dir: string): { path: string; bytes: Uint8Array }[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((p) => statSync(join(dir, p)).isFile())
    .map((p) => ({ path: p.split(sep).join("/"), bytes: readFileSync(join(dir, p)) }));
}

// Any file under scripts/ means hosts will ask for approval before running the skill.
export function hasScripts(dir: string): boolean {
  const scripts = join(dir, "scripts");
  return existsSync(scripts) && readFolder(scripts).length > 0;
}

// SPDX id from the text of a LICENSE file, for the allowlisted licenses only.
export function detectLicense(text: string): string | null {
  const t = text.replace(/\s+/g, " ");
  if (/Apache License,? Version 2\.0/i.test(t)) return "Apache-2.0";
  if (/Permission is hereby granted, free of charge/i.test(t)) return "MIT";
  if (/CC0 1\.0 Universal/i.test(t)) return "CC0-1.0";
  if (/Attribution 4\.0 International/i.test(t)) return "CC-BY-4.0";
  if (/Redistribution and use in source and binary forms/i.test(t)) return /Neither the name/i.test(t) ? "BSD-3-Clause" : "BSD-2-Clause";
  return null;
}

export async function originLicense(repo: string, commit: string, fetchFn: typeof fetch): Promise<string | undefined> {
  for (const name of LICENSE_FILES) {
    const res = await fetchFn(`https://raw.githubusercontent.com/${repo}/${commit}/${name}`);
    if (res.ok) return res.text();
  }
  return undefined;
}

function embodiedErrors(embodiment: string[], md: string | undefined): string[] {
  const errors: string[] = [];
  if (embodiment.length === 0) errors.push("SKILL.md: an embodied skill declares metadata io.pluganything/embodiment (comma-separated body classes)");
  if (md === undefined) return [...errors, `${EMBODIED_MD} is missing`];
  if (!md.replace(/\s+/g, " ").toLowerCase().includes(DISCLAIMER)) errors.push(`${EMBODIED_MD}: add the disclaimer "${DISCLAIMER}"`);
  const headings = md.split("\n").filter((l) => /^#{2,3} /.test(l)).map((l) => l.replace(/^#+ /, "").toLowerCase());
  const missing = EMBODIED_SECTIONS.filter((s) => !headings.some((h) => h.startsWith(s.toLowerCase())));
  if (missing.length) errors.push(`${EMBODIED_MD}: missing section(s): ${missing.join(", ")}`);
  return errors;
}

// The repo root is the folder holding the skill's catalog root, so a checkout extracted elsewhere works too.
function repoRootOf(dir: string): string | null {
  const parts = resolve(dir).split(sep);
  const at = Math.max(...CATALOG_ROOTS.map((r) => parts.lastIndexOf(r)));
  return at < 0 ? null : parts.slice(0, at).join(sep) || sep;
}

// The registry serves one server per skill name (M9), so a name must be unique across skills/ and meta-skill/.
function duplicateNames(dir: string, name: string): string[] {
  const abs = resolve(dir);
  const repo = repoRootOf(dir);
  if (repo === null) return [];
  const owners: string[] = [];
  for (const root of CATALOG_ROOTS.map((r) => join(repo, r)).filter((r) => existsSync(r))) {
    for (const p of readdirSync(root, { recursive: true, encoding: "utf8" })) {
      if (!p.endsWith("SKILL.md") || p.split(sep).pop() !== "SKILL.md") continue;
      const other = join(root, p, "..");
      if (other === abs) continue;
      try {
        if (parseFrontmatter(readFileSync(join(root, p), "utf8")).name === name) owners.push(relative(repo, other).split(sep).join("/"));
      } catch {
        // An unparsable SKILL.md fails its own check.
      }
    }
  }
  return owners.map((o) => `name "${name}" is already used by ${o}: skill names must be unique`);
}

// CR-5: behaviour-test scenarios in evals/evals.json, checked with the parser the test consumer uses.
function scenarioErrors(files: { path: string; bytes: Uint8Array }[], embodied: boolean): string[] {
  const evals = files.find((f) => f.path === "evals/evals.json");
  if (!evals) return [];
  try {
    const scenarios = scenariosFromEvals(new TextDecoder().decode(evals.bytes));
    if (scenarios.length > 0 && !embodied) return ["evals/evals.json: io.pluganything/scenario entries are only for embodied skills"];
    return [];
  } catch (err) {
    return [`evals/evals.json: ${err instanceof Error ? err.message : String(err)}`];
  }
}

// M17 (CR-6): benchmark suites, benchmarks/<name>/<version>/suite.json. A version enters only with the owner's recorded
// approval (approvedBy, set only by the owner, who reviews every PR) and never changes once approved: a change is a new
// version. The Worker pins each version's digest when it first runs it, so a change that slipped through still fails.
export const SUITE_APPROVERS = ["simonediroma"];
const SUITES_DIR = "benchmarks";

export function suitePaths(repo: string): string[] {
  const root = join(repo, SUITES_DIR);
  if (!existsSync(root)) return [];
  return readdirSync(root, { recursive: true, encoding: "utf8" })
    .map((p) => p.split(sep).join("/"))
    .filter((p) => p.endsWith("/suite.json"))
    .map((p) => `${SUITES_DIR}/${p}`)
    .sort();
}

const readJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};
const approved = (raw: unknown) => typeof (raw as { approvedBy?: unknown })?.approvedBy === "string";

// base(path) = the file's text on the PR's base, or null; removed = suite paths deleted by the PR.
export async function checkSuites(repo: string, base: (path: string) => string | null, removed: string[] = []): Promise<string[]> {
  const errors: string[] = [];
  for (const path of suitePaths(repo)) {
    const where = path.slice(0, -"/suite.json".length).slice(SUITES_DIR.length + 1);
    const raw = readJson(readFileSync(join(repo, path), "utf8"));
    if (raw === undefined) {
      errors.push(`${path}: not valid JSON`);
      continue;
    }
    let suite: Suite;
    try {
      suite = parseSuite(raw);
    } catch (e) {
      errors.push(`${path}: ${(e as Error).message}`);
      continue;
    }
    if (`${suite.name}/${suite.version}` !== where) errors.push(`${path}: must be benchmarks/${suite.name}/${suite.version}/suite.json`);
    if (suite.approvedBy === null) errors.push(`${where}: needs the owner's approval: approvedBy is set only by the owner, on review`);
    else if (!SUITE_APPROVERS.includes(suite.approvedBy)) errors.push(`${where}: approvedBy "${suite.approvedBy}" is not a suite approver`);
    const before = base(path);
    const old = before === null ? undefined : readJson(before);
    if (approved(old) && (await suiteDigest(old)) !== (await suiteDigest(raw))) errors.push(`${where} is approved and cannot change: add a new version`);
  }
  for (const path of removed) {
    const before = base(path);
    if (before !== null && approved(readJson(before))) errors.push(`${path.slice(SUITES_DIR.length + 1, -"/suite.json".length)} is approved and cannot be removed`);
  }
  return errors;
}

function diskSuites(repo: string): Suite[] {
  return suitePaths(repo).flatMap((p) => {
    try {
      return [parseSuite(JSON.parse(readFileSync(join(repo, p), "utf8")))];
    } catch {
      return []; // checkSuites reports it
    }
  });
}

// metadata io.pluganything/benchmark must name an approved suite of this repo.
function benchmarkErrors(dir: string, skillMd: string): string[] {
  let ref;
  try {
    ref = benchmarkRef(parseFrontmatter(skillMd));
  } catch (e) {
    return [`SKILL.md: ${(e as Error).message}`];
  }
  if (ref === null) return [];
  const label = ref.version ? `${ref.name}@${ref.version}` : ref.name;
  const repo = repoRootOf(dir);
  const all = repo === null ? [] : diskSuites(repo);
  const known = all.filter((s) => s.name === ref.name && (ref.version === null || s.version === ref.version));
  if (known.length === 0) return [`SKILL.md: unknown benchmark suite "${label}"`];
  if (latestApproved(all, ref) === null) return [`SKILL.md: benchmark suite "${label}" is not approved yet`];
  return [];
}

// Returns readable reasons; empty means the skill passes.
export async function checkSkill(dir: string, opts: CheckOptions = {}): Promise<string[]> {
  const errors: string[] = [];
  const all = readFolder(dir);
  const files = all.filter((f) => f.path !== "PROVENANCE.json");

  let license: string | null = null;
  let embodied = false;
  try {
    const meta = validateBundle({ id: skillIdOf(dir), files });
    license = meta.license;
    const md = files.find((f) => f.path === EMBODIED_MD);
    embodied = meta.embodied !== null || md !== undefined;
    if (embodied) errors.push(...embodiedErrors(meta.embodied?.embodiment ?? [], md && new TextDecoder().decode(md.bytes)));
    errors.push(...duplicateNames(dir, meta.name));
    errors.push(...scenarioErrors(files, embodied));
    errors.push(...benchmarkErrors(dir, new TextDecoder().decode(files.find((f) => f.path === "SKILL.md")!.bytes)));
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  const provFile = all.find((f) => f.path === "PROVENANCE.json");
  if (!provFile) return [...errors, "PROVENANCE.json is missing"];
  let raw: unknown;
  try {
    raw = JSON.parse(new TextDecoder().decode(provFile.bytes));
  } catch {
    return [...errors, "PROVENANCE.json is not valid JSON"];
  }
  let provenance;
  try {
    provenance = parseProvenance(raw);
  } catch (err) {
    return [...errors, err instanceof Error ? err.message : String(err)];
  }

  if (embodied && !provenance.reviewedBy) {
    errors.push("PROVENANCE.json: an embodied skill is published only after a human review: add reviewedBy (GitHub login of the reviewer)");
  }
  if (opts.author && provenance.onBehalfOf !== opts.author) {
    errors.push(`PROVENANCE.json: onBehalfOf "${provenance.onBehalfOf}" must be the PR author "${opts.author}"`);
  }
  if (provenance.origin && license) {
    const { repo, commit } = provenance.origin;
    const text = await originLicense(repo, commit, opts.fetch ?? fetch);
    const spdx = text === undefined ? undefined : detectLicense(text);
    if (text === undefined) errors.push(`origin ${repo}@${commit}: no LICENSE file found`);
    else if (spdx === null) errors.push(`origin ${repo}@${commit}: LICENSE not recognized as an allowed license`);
    else if (spdx !== license) errors.push(`origin ${repo} is licensed ${spdx}, but SKILL.md says ${license}`);
  }
  return errors;
}
