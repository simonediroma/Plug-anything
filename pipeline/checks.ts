// PR checks for one skill folder. Skill files are only read, never executed.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { parseFrontmatter } from "../worker/src/catalog/frontmatter";
import { parseProvenance } from "../worker/src/catalog/provenance";
import { validateBundle } from "../worker/src/catalog/store";
import { scenariosFromEvals } from "../worker/src/tests/behaviour/scenario";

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

// The registry serves one server per skill name (M9), so a name must be unique across skills/ and meta-skill/.
// The repo root is the folder holding the skill's catalog root, so a checkout extracted elsewhere works too.
function duplicateNames(dir: string, name: string): string[] {
  const abs = resolve(dir);
  const parts = abs.split(sep);
  const at = Math.max(...CATALOG_ROOTS.map((r) => parts.lastIndexOf(r)));
  if (at < 0) return [];
  const repo = parts.slice(0, at).join(sep) || sep;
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
