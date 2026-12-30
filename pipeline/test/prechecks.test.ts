// M13 follow-up: the PR checks a batch must pass, run by the importer on each candidate before batching.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { frontmatterDetail, prechecks, type Precheck } from "../import/prechecks";
import { RULES_DIR, scanArgs } from "../scan";

const FIXTURES = join(import.meta.dirname, "fixtures/import");
const files = (name: string) =>
  readdirSync(join(FIXTURES, name)).map((path) => ({ path, bytes: new Uint8Array(readFileSync(join(FIXTURES, name, path))) }));
const installed = (tool: string) => spawnSync(tool, ["--version"], { stdio: "ignore" }).status === 0;
const tools = installed("agentskills") && installed("skill-scanner");

describe("frontmatterDetail (agentskills validate output → field names, never file text)", () => {
  it("names the unexpected fields", () => {
    const stderr = [
      "Validation failed for /tmp/x/triggers-field:",
      "  - Unexpected fields in frontmatter: triggers, version. Only ['allowed-tools', 'compatibility', 'description', 'license', 'metadata', 'name'] are allowed.",
      "",
    ].join("\n");
    expect(frontmatterDetail(stderr)).toBe("unexpected fields: triggers, version");
  });

  it("maps every other problem to a fixed label, without quoting the value", () => {
    const stderr = [
      "Validation failed for /tmp/x/y:",
      "  - Invalid YAML in frontmatter: While scanning",
      '  in "<unicode string>", line 5, column 11:',
      "    - ::error::secret value",
      "  - Skill name 'Evil::x' must be lowercase",
      "  - Description exceeds 1024 character limit (2000 chars)",
      "  - Field 'compatibility' must be a string",
      "  - Unexpected fields in frontmatter: ok-field, bad\u0007field. Only [...] are allowed.",
      "  - Something new from a later version",
    ].join("\n");
    expect(frontmatterDetail(stderr)).toBe(
      "invalid YAML; invalid name; invalid description; invalid compatibility; unexpected fields: ok-field, (unprintable); other",
    );
  });

  it("falls back to a fixed message when nothing is listed", () => {
    expect(frontmatterDetail("")).toBe("rejected by agentskills validate");
  });
});

describe("pr-checks parity", () => {
  const prChecks = readFileSync(join(import.meta.dirname, "../../.github/workflows/pr-checks.yml"), "utf8");
  const importYml = readFileSync(join(import.meta.dirname, "../../.github/workflows/import.yml"), "utf8");

  it("installs the same skills-ref and skill-scanner versions as pr-checks", () => {
    const pins = (yml: string) => /pip install (skills-ref==\S+ cisco-ai-skill-scanner==\S+)/.exec(yml)?.[1];
    expect(pins(importYml)).toBeDefined();
    expect(pins(importYml)).toBe(pins(prChecks));
  });

  it("the static scan has pr-checks' flags plus our rule pack (added to the bundled rules, as in pr-scan)", () => {
    const flags = /skill-scanner scan "\$dir" ([^|]+?) \|\|/.exec(prChecks)![1]!.split(" ");
    const args = scanArgs("d", { llm: false, jsonPath: "/t/r.json" });
    const rest = args.filter((a, i) => !["--format", "json", "--output-json", "/t/r.json", "--trusted-rule-pack", RULES_DIR].includes(a) && i > 1);
    expect(rest).toEqual(flags);
    expect(args).toContain("--trusted-rule-pack");
    expect(args).not.toContain("--custom-rules");
  });
});

// Skipped where the tools are not installed (npm test in deploy.yml); each scan pass takes a few seconds.
describe.skipIf(!tools)("prechecks (real agentskills + skill-scanner, fixtures)", { timeout: 60_000 }, () => {
  let check: Precheck;
  beforeAll(() => {
    check = prechecks();
  });

  it("discards a frontmatter field outside the Agent Skills spec as invalid_frontmatter", () => {
    expect(check("triggers-field", files("triggers-field"))).toEqual({ reason: "invalid_frontmatter", detail: "unexpected fields: triggers, version" });
  });

  it("discards a high static finding as scan, with the rule ids only", () => {
    expect(check("subprocess-block", files("subprocess-block"))).toEqual({ reason: "scan", detail: "MDBLOCK_PYTHON_SUBPROCESS" });
  });

  it("passes a clean skill", () => {
    const clean = files("triggers-field").map((f) => ({
      ...f,
      bytes: new TextEncoder().encode(new TextDecoder().decode(f.bytes).replace(/^triggers:.*\n|^version:.*\n/gm, "")),
    }));
    expect(check("triggers-field", clean)).toBeNull();
  });
});
