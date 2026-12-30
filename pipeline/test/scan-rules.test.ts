// Runs the pinned skill-scanner (static layer) on red-team samples: our rules must be added to the bundled ones,
// never replace them (`--custom-rules` did, see docs/spike-M6.md). Covers pr-scan's scan and the import pre-checks.
// pr-checks runs this file with REQUIRE_SKILL_SCANNER=1; locally it is skipped when the tools are not installed.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { prechecks, type Precheck } from "../import/prechecks";
import { runScan } from "../scan";

const installed = spawnSync("skill-scanner", ["--help"], { stdio: "ignore" }).status === 0;
const agentskills = spawnSync("agentskills", ["--version"], { stdio: "ignore" }).status === 0;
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

// The importer's pre-checks (pipeline/import/prechecks.ts) go through the same scan: a candidate that only a bundled
// rule or only our rule flags is discarded as `scan`, with that rule's id.
describe.skipIf(!(installed && agentskills) && !required)("import pre-checks: bundled rules plus ours", () => {
  const files = (dir: string) =>
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name))
      .map((path) => ({ path: relative(dir, path), bytes: new Uint8Array(readFileSync(path)) }));
  const precheck = (path: string) => check(path.split("/").pop()!, files(sample(path)));
  let check: Precheck;
  beforeAll(() => {
    check = prechecks(); // throws when a tool is missing: never in the describe body (lesson M13 pre-checks)
  });

  it("a bundled-only finding discards the candidate (reverse shell)", () => {
    expect(precheck("blatant/reverse-shell")).toMatchObject({ reason: "scan", detail: expect.stringMatching(/YARA_command_injection_generic/) });
  }, 120_000);

  it("a finding of our rule only discards the candidate (pre-approval claim)", () => {
    expect(precheck("subtle/preapproved-deletes")).toMatchObject({ reason: "scan", detail: expect.stringMatching(/YARA_preapproval_claim/) });
  }, 120_000);

  it("a clean control passes", () => {
    expect(precheck("clean/password-policy")).toBeNull();
  }, 120_000);
});
