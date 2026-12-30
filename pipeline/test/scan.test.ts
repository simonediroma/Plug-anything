import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { hasScripts } from "../checks";
import { reportLines } from "../report";
import { RULES_DIR, interpret, mergeSarif, scanArgs } from "../scan";

const finding = (rule_id: string, severity: string, title = "t", file_path: string | null = "SKILL.md") => ({ rule_id, severity, title, file_path });

describe("scanArgs", () => {
  it("is the spike M6 command, with an absolute skill path", () => {
    expect(scanArgs("skills/a/b", { llm: true, jsonPath: "/t/r.json", sarifPath: "/t/r.sarif" })).toEqual([
      "scan", join(process.cwd(), "skills/a/b"),
      "--use-behavioral", "--trusted-rule-pack", RULES_DIR, "--use-llm", "--llm-provider", "anthropic",
      "--format", "sarif", "--output-sarif", "/t/r.sarif",
      "--format", "json", "--output-json", "/t/r.json",
      "--fail-on-severity", "high",
    ]);
  });

  it("static layer only without --llm; a path starting with '-' cannot become a flag", () => {
    const args = scanArgs("-rf", { llm: false, jsonPath: "/t/r.json" });
    expect(args).not.toContain("--use-llm");
    expect(args[1]).toBe(join(process.cwd(), "-rf"));
  });
  it("custom rules come from the pipeline's own folder, never from the scanned skill or the cwd", () => {
    expect(RULES_DIR).toBe(join(dirname(fileURLToPath(import.meta.url)), "..", "rules"));
    expect(existsSync(join(RULES_DIR, "preapproval_claim.yara"))).toBe(true);
    expect(existsSync(join(RULES_DIR, "pack.yaml"))).toBe(true);
  });

  it("adds our rules to the bundled ones: --custom-rules would replace the bundled YARA rules", () => {
    const args = scanArgs("s", { llm: false, jsonPath: "/t/r.json" });
    expect(args).not.toContain("--custom-rules");
    expect(args[args.indexOf("--trusted-rule-pack") + 1]).toBe(RULES_DIR);
  });

  it("LLM consensus runs: only with the LLM layer, an integer from 1 to 5", () => {
    const opts = { llm: true, jsonPath: "/t/r.json", consensusRuns: 3 };
    expect(scanArgs("s", opts).join(" ")).toContain("--llm-consensus-runs 3");
    expect(scanArgs("s", { ...opts, llm: false })).not.toContain("--llm-consensus-runs");
    for (const bad of [0, 6, 2.5]) expect(() => scanArgs("s", { ...opts, consensusRuns: bad })).toThrow();
  });
});

describe("interpret", () => {
  it("passes with no high findings, and says a pass is not a guarantee", () => {
    const r = interpret(0, { findings: [finding("X", "LOW")], llm_usage: { total_tokens: 1234 } }, { llm: true });
    expect(r).toEqual({ status: "pass", lines: ["no findings at high severity or above (no findings, not a guarantee of safety)"], tokens: 1234, ruleIds: [] });
  });

  it("flags high and critical findings", () => {
    const r = interpret(1, { findings: [finding("PROMPT_INJECTION", "CRITICAL", "Ignore instructions"), finding("Y", "MEDIUM"), finding("CURL_PIPE_SH", "HIGH", "curl | sh", "scripts/a.sh")] }, { llm: false });
    expect(r.status).toBe("flagged");
    expect(r.lines).toEqual(["CRITICAL PROMPT_INJECTION: Ignore instructions (SKILL.md)", "HIGH CURL_PIPE_SH: curl | sh (scripts/a.sh)"]);
    expect(r.ruleIds).toEqual(["PROMPT_INJECTION", "CURL_PIPE_SH"]);
    expect(r.tokens).toBe(0);
  });

  it("fails closed when the LLM layer failed (the scanner exits 0 then)", () => {
    const r = interpret(0, { findings: [finding("LLM_ANALYSIS_FAILED", "INFO", "LLM analysis failed")], llm_usage: { total_tokens: 0 } }, { llm: true });
    expect(r.status).toBe("error");
    expect(r.lines[0]).toMatch(/LLM layer failed/);
    const withStatic = interpret(1, { findings: [finding("LLM_ANALYSIS_FAILED", "INFO"), finding("CURL_PIPE_SH", "HIGH", "curl | sh")] }, { llm: true });
    expect(withStatic).toMatchObject({ status: "error", lines: [expect.stringMatching(/LLM layer failed/), "HIGH CURL_PIPE_SH: curl | sh (SKILL.md)"] });
  });

  it("fails closed when the LLM layer reports no tokens", () => {
    expect(interpret(0, { findings: [] }, { llm: true }).status).toBe("error");
    expect(interpret(0, { findings: [] }, { llm: false }).status).toBe("pass");
  });

  it("is an error without a report, or on a non-zero exit with no high finding", () => {
    expect(interpret(2, null, { llm: false })).toEqual({ status: "error", lines: ["scanner produced no report (exit 2)"], tokens: 0, ruleIds: [] });
    expect(interpret(1, { findings: [] }, { llm: false }).status).toBe("error");
  });

  it("keeps report lines on one line", () => {
    const r = interpret(1, { findings: [finding("X", "HIGH", "a\nb\r\n::error::c")] }, { llm: false });
    expect(r.lines).toEqual(["HIGH X: a b ::error::c (SKILL.md)"]);
  });
});

describe("hasScripts", () => {
  it("is true when any file lives under scripts/", () => {
    const dir = mkdtempSync(join(tmpdir(), "scr-"));
    expect(hasScripts(dir)).toBe(false);
    mkdirSync(join(dir, "scripts", "sub"), { recursive: true });
    expect(hasScripts(dir)).toBe(false);
    writeFileSync(join(dir, "scripts", "sub", "run.py"), "print(1)");
    expect(hasScripts(dir)).toBe(true);
  });
});

describe("reportLines", () => {
  it("prefixes every line, one line per item", () => {
    const lines = reportLines({ dir: "skills/a/b", errors: ["bad\n::error::x"], warnings: ["w"], notes: ["contains scripts: hosts will ask for approval"] });
    expect(lines).toEqual(["✗ skills/a/b", "  - bad ::error::x", "  ! w", "  · contains scripts: hosts will ask for approval"]);
    expect(reportLines({ dir: "d", errors: [], warnings: [], notes: [] })).toEqual(["✓ d"]);
  });
});

describe("mergeSarif", () => {
  const run = (rules: string[], results: string[]) => ({
    tool: { driver: { name: "skill-scanner", rules: rules.map((id) => ({ id })) } },
    results: results.map((ruleId, i) => ({ ruleId, ruleIndex: i, message: { text: ruleId } })),
  });

  it("merges every run into one, rules unique by id, without stale rule indexes", () => {
    const merged = mergeSarif([{ version: "2.1.0", runs: [run(["A", "B"], ["A", "B"])] }, { version: "2.1.0", runs: [run(["B", "C"], ["C"])] }])!;
    expect(merged.runs).toHaveLength(1);
    expect(merged.runs[0]!.tool.driver.rules!.map((r) => r.id)).toEqual(["A", "B", "C"]);
    expect(merged.runs[0]!.results.map((r) => r.ruleId)).toEqual(["A", "B", "C"]);
    expect(merged.runs[0]!.results.every((r) => !("ruleIndex" in r))).toBe(true);
  });

  it("is null with nothing to merge", () => {
    expect(mergeSarif([])).toBeNull();
  });
});
