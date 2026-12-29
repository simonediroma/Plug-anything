// Pre-checks of the curated import (M13 follow-up): the checks a skill must pass in its PR, run on each candidate
// before batching, so one failing skill no longer blocks a PR of 20. Same tools, pins and flags as the PR
// workflows, never a second rule set: `agentskills validate` (skills-ref, pinned in pr-checks.yml) and skill-scanner's
// static pass twice, as pr-checks runs it (bundled rules) and as pr-scan does (our rules, which replace the bundled
// YARA set). The LLM layer and the web plagiarism check need secrets: they stay in pr-scan.
// Reasons carry field names or rule ids only, never file text.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { BundleFile } from "../../worker/src/catalog/manifest";
import { runScan } from "../scan";
import { folderWrites } from "./importer";

export type PrecheckFailure = { reason: "invalid_frontmatter" | "scan"; detail: string };
// name = the skill's name: the folder is named after it, as under skills/imported/<owner>/ (agentskills checks it).
export type Precheck = (name: string, files: BundleFile[]) => PrecheckFailure | null;

const FIELD_RE = /^[A-Za-z0-9_-]{1,64}$/;
const LABELS: [RegExp, string][] = [
  [/^Invalid YAML in frontmatter/, "invalid YAML"],
  [/^SKILL\.md (must start|frontmatter)/, "invalid frontmatter block"],
  [/^(Skill name|Directory name|Field 'name'|Missing required field in frontmatter: name)/, "invalid name"],
  [/^(Description exceeds|Field 'description'|Missing required field in frontmatter: description)/, "invalid description"],
  [/^(Compatibility exceeds|Field 'compatibility')/, "invalid compatibility"],
];

// agentskills validate's error list → field names and fixed labels. Its messages quote values: never echoed.
export function frontmatterDetail(stderr: string): string {
  const out: string[] = [];
  for (const line of stderr.split("\n")) {
    const error = /^ {2}- (.*)$/.exec(line)?.[1];
    if (error === undefined) continue;
    const fields = /^Unexpected fields in frontmatter: (.*?)\. Only \[/.exec(error)?.[1];
    const label = fields !== undefined
      ? `unexpected fields: ${fields.split(", ").map((f) => (FIELD_RE.test(f) ? f : "(unprintable)")).join(", ")}`
      : (LABELS.find(([re]) => re.test(error))?.[1] ?? "other");
    if (!out.includes(label)) out.push(label);
  }
  return out.length ? out.join("; ") : "rejected by agentskills validate";
}

function validate(dir: string): string | null {
  const r = spawnSync("agentskills", ["validate", dir], { encoding: "utf8", stdio: ["ignore", "ignore", "pipe"], timeout: 60_000 });
  if (r.status === 0) return null;
  if (r.status === 1) return frontmatterDetail(r.stderr);
  throw new Error(`agentskills validate did not run (exit ${r.status})`);
}

function scan(dir: string): string | null {
  const ids = new Set<string>();
  for (const customRules of [false, true]) {
    const r = runScan(dir, { llm: false, customRules, jsonPath: join(dirname(dir), `scan-${customRules}.json`) });
    if (r.status === "error") return "scanner error";
    for (const id of r.ruleIds) ids.add(id);
  }
  return ids.size ? [...ids].join(", ") : null;
}

// The real checks. Throws when a tool is missing, so a misconfigured job fails instead of discarding everything.
export function prechecks(): Precheck {
  for (const tool of ["agentskills", "skill-scanner"]) {
    if (spawnSync(tool, ["--version"], { stdio: "ignore" }).status !== 0) {
      throw new Error(`${tool} is not installed: pip install the versions pinned in .github/workflows/pr-checks.yml`);
    }
  }
  const root = mkdtempSync(join(tmpdir(), "import-precheck-"));
  let n = 0;
  return (name, files) => {
    const dir = join(root, String(n++), name);
    for (const w of folderWrites(dir, files)) {
      mkdirSync(dirname(w.path), { recursive: true });
      writeFileSync(w.path, w.bytes, { flag: "wx" });
    }
    const frontmatter = validate(dir);
    if (frontmatter) return { reason: "invalid_frontmatter", detail: frontmatter };
    const findings = scan(dir);
    return findings ? { reason: "scan", detail: findings } : null;
  };
}
