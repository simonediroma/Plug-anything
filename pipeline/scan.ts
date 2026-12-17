// Injection and script scan (spike M6): Cisco AI Defense skill-scanner, pinned in the workflows
// (cisco-ai-skill-scanner==2.3.3; a bump re-runs `npm run redteam` in the same PR).
// The skill folder is passed as one argv entry (never through a shell) and only read by the scanner.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { oneLine } from "./plagiarism";

type Finding = { rule_id?: string; severity?: string; title?: string; file_path?: string | null };
export type ScanJson = { findings?: Finding[]; llm_usage?: { total_tokens?: number } };
export type ScanResult = { status: "pass" | "flagged" | "error"; lines: string[]; tokens: number };
export type ScanOptions = { llm: boolean; jsonPath: string; sarifPath?: string };

const BLOCKING = new Set(["HIGH", "CRITICAL"]);

export function scanArgs(dir: string, opts: ScanOptions): string[] {
  return [
    "scan", resolve(dir),
    "--use-behavioral",
    ...(opts.llm ? ["--use-llm", "--llm-provider", "anthropic"] : []),
    ...(opts.sarifPath ? ["--format", "sarif", "--output-sarif", opts.sarifPath] : []),
    "--format", "json", "--output-json", opts.jsonPath,
    "--fail-on-severity", "high",
  ];
}

// The scanner exits 0 when its LLM layer fails (it reports an INFO finding instead): fail closed.
export function interpret(exitCode: number | null, report: ScanJson | null, opts: { llm: boolean }): ScanResult {
  if (!report) return { status: "error", lines: [`scanner produced no report (exit ${exitCode})`], tokens: 0 };
  const findings = report.findings ?? [];
  const tokens = report.llm_usage?.total_tokens ?? 0;
  const llmFailed = findings.find((f) => f.rule_id === "LLM_ANALYSIS_FAILED");
  if (opts.llm && llmFailed) return { status: "error", lines: [`LLM layer failed: ${oneLine(llmFailed.title ?? "", 200)}`], tokens };
  if (opts.llm && tokens === 0) return { status: "error", lines: ["LLM layer reported no token usage: semantic scan not run"], tokens };
  const high = findings.filter((f) => BLOCKING.has(String(f.severity).toUpperCase()));
  if (high.length) {
    const lines = high.map((f) => oneLine(`${f.severity} ${f.rule_id}: ${f.title ?? ""} (${f.file_path ?? "skill"})`, 300));
    return { status: "flagged", lines, tokens };
  }
  if (exitCode !== 0) return { status: "error", lines: [`scanner exited ${exitCode} without a high finding`], tokens };
  return { status: "pass", lines: ["no findings at high severity or above (no findings, not a guarantee of safety)"], tokens };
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
