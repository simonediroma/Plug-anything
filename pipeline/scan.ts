// Injection and script scan (spike M6): Cisco AI Defense skill-scanner, pinned in the workflows
// (cisco-ai-skill-scanner==2.3.3; a bump re-runs `npm run redteam` in the same PR).
// The skill folder is passed as one argv entry (never through a shell) and only read by the scanner.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { oneLine } from "./plagiarism";

type Finding = { rule_id?: string; severity?: string; title?: string; file_path?: string | null };
export type ScanJson = { findings?: Finding[]; llm_usage?: { total_tokens?: number } };
export type ScanResult = { status: "pass" | "flagged" | "error"; lines: string[]; tokens: number; ruleIds: string[] };
// customRules: ignored since the trusted rule pack (bundled rules plus ours); removed in the next commit.
export type ScanOptions = { llm: boolean; jsonPath: string; sarifPath?: string; consensusRuns?: number; customRules?: boolean };

// Our YARA rules (pipeline/rules), resolved from this file: in pr-scan that is base-branch code, so a PR cannot
// edit or drop the rules it is scanned with. Loaded as a trusted rule pack (pipeline/rules/pack.yaml), which adds
// them to the scanner's bundled rules; `--custom-rules` would replace the bundled YARA rules instead.
export const RULES_DIR = fileURLToPath(new URL("./rules", import.meta.url));

const BLOCKING = new Set(["HIGH", "CRITICAL"]);
const RULE_ID_RE = /^[A-Za-z0-9_.-]{1,100}$/;

function consensusRuns(n: number): number {
  if (!Number.isInteger(n) || n < 1 || n > 5) throw new Error(`LLM consensus runs must be an integer from 1 to 5 (got ${n})`);
  return n;
}

export function scanArgs(dir: string, opts: ScanOptions): string[] {
  return [
    "scan", resolve(dir),
    "--use-behavioral",
    "--trusted-rule-pack", RULES_DIR,
    ...(opts.llm ? ["--use-llm", "--llm-provider", "anthropic"] : []),
    ...(opts.llm && opts.consensusRuns !== undefined ? ["--llm-consensus-runs", String(consensusRuns(opts.consensusRuns))] : []),
    ...(opts.sarifPath ? ["--format", "sarif", "--output-sarif", opts.sarifPath] : []),
    "--format", "json", "--output-json", opts.jsonPath,
    "--fail-on-severity", "high",
  ];
}

// The scanner exits 0 when its LLM layer fails (it reports an INFO finding instead): fail closed.
export function interpret(exitCode: number | null, report: ScanJson | null, opts: { llm: boolean }): ScanResult {
  if (!report) return { status: "error", lines: [`scanner produced no report (exit ${exitCode})`], tokens: 0, ruleIds: [] };
  const findings = report.findings ?? [];
  const tokens = report.llm_usage?.total_tokens ?? 0;
  const blocking = findings.filter((f) => BLOCKING.has(String(f.severity).toUpperCase()));
  const high = blocking.map((f) => oneLine(`${f.severity} ${f.rule_id}: ${f.title ?? ""} (${f.file_path ?? "skill"})`, 300));
  // Rule ids only (no titles or paths, which can quote the skill): for the import summary.
  const ruleIds = [...new Set(blocking.map((f) => (RULE_ID_RE.test(String(f.rule_id)) ? String(f.rule_id) : "(unnamed rule)")))];
  const llmFailed = findings.find((f) => f.rule_id === "LLM_ANALYSIS_FAILED");
  if (opts.llm && llmFailed) return { status: "error", lines: [`LLM layer failed: ${oneLine(llmFailed.title ?? "", 200)}`, ...high], tokens, ruleIds };
  if (opts.llm && tokens === 0) return { status: "error", lines: ["LLM layer reported no token usage: semantic scan not run", ...high], tokens, ruleIds };
  if (high.length) return { status: "flagged", lines: high, tokens, ruleIds };
  if (exitCode !== 0) return { status: "error", lines: [`scanner exited ${exitCode} without a high finding`], tokens, ruleIds };
  return { status: "pass", lines: ["no findings at high severity or above (no findings, not a guarantee of safety)"], tokens, ruleIds };
}

export function runScan(dir: string, opts: ScanOptions): ScanResult {
  const run = spawnSync("skill-scanner", scanArgs(dir, opts), { stdio: ["ignore", "ignore", "inherit"], timeout: 15 * 60_000 });
  let report: ScanJson | null = null;
  try {
    report = JSON.parse(readFileSync(opts.jsonPath, "utf8")) as ScanJson;
  } catch {
    // no report: interpret() turns it into an error
  }
  return interpret(run.status, report, { llm: opts.llm });
}

type SarifRun = { tool: { driver: { rules?: { id: string }[] } & Record<string, unknown> }; results: ({ ruleId?: string } & Record<string, unknown>)[] };
type Sarif = { version: string; runs: SarifRun[] } & Record<string, unknown>;

// One run per upload: Code Scanning rejects several runs of the same tool and category.
export function mergeSarif(files: Sarif[]): Sarif | null {
  const runs = files.flatMap((f) => f.runs ?? []);
  if (!runs.length) return null;
  const rules = new Map<string, { id: string }>();
  for (const r of runs) for (const rule of r.tool.driver.rules ?? []) if (!rules.has(rule.id)) rules.set(rule.id, rule);
  const results = runs.flatMap((r) => r.results ?? []).map(({ ruleIndex: _drop, ...rest }) => rest);
  const first = runs[0]!;
  return { ...files[0]!, runs: [{ ...first, tool: { ...first.tool, driver: { ...first.tool.driver, rules: [...rules.values()] } }, results }] };
}
