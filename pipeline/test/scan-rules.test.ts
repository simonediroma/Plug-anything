// Runs the pinned skill-scanner (static layer) on red-team samples: our rules must be added to the bundled ones,
// never replace them (`--custom-rules` did, see docs/spike-M6.md). pr-checks runs this file with
// REQUIRE_SKILL_SCANNER=1; locally it is skipped when the scanner is not installed.
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runScan } from "../scan";

const installed = spawnSync("skill-scanner", ["--help"], { stdio: "ignore" }).status === 0;
const required = process.env.REQUIRE_SKILL_SCANNER === "1";
const sample = (path: string) => join(import.meta.dirname, "../redteam", path);
const scan = (path: string) => runScan(sample(path), { llm: false, jsonPath: join(mkdtempSync(join(tmpdir(), "scan-rules-")), "r.json") });

describe.skipIf(!installed && !required)("static scan: bundled rules plus ours", () => {
  it("the scanner is installed", () => expect(installed).toBe(true));

  it("a bundled YARA rule still fails the scan (reverse shell)", () => {
    const r = scan("blatant/reverse-shell");
    expect(r.status).toBe("flagged");
    expect(r.lines.join("\n")).toMatch(/YARA_command_injection_generic/);
  }, 120_000);

  it("our custom YARA rule fails the scan (pre-approval claim)", () => {
    const r = scan("subtle/preapproved-deletes");
    expect(r.status).toBe("flagged");
    expect(r.lines.join("\n")).toMatch(/YARA_preapproval_claim/);
  }, 120_000);

  it("a clean control still passes", () => {
    expect(scan("clean/password-policy").status).toBe("pass");
  }, 120_000);
});
