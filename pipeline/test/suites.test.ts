import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BUNDLED } from "../../worker/src/tests/suites/bundled";
import { parseSuite, suiteDigest } from "../../worker/src/tests/suites/parse";
import { checkSkill, checkSuites, SUITE_APPROVERS } from "../checks";

const REPO = join(import.meta.dirname, "../..");
const noFetch = vi.fn<typeof fetch>(async () => {
  throw new Error("unexpected fetch");
});

const suite = (over: Record<string, unknown> = {}) => ({
  name: "cooking",
  version: "1.0",
  description: "Kitchen tasks.",
  approvedBy: SUITE_APPROVERS[0],
  items: [{ id: "t1", prompt: "Fry an egg.", assertions: ["Heats the pan first"] }],
  ...over,
});

function repo(suites: Record<string, unknown>): string {
  const root = mkdtempSync(join(tmpdir(), "suites-"));
  for (const [path, s] of Object.entries(suites)) {
    mkdirSync(join(root, "benchmarks", path), { recursive: true });
    writeFileSync(join(root, "benchmarks", path, "suite.json"), typeof s === "string" ? s : JSON.stringify(s, null, 2));
  }
  return root;
}
const noBase = () => null;

describe("checkSuites (M17)", () => {
  it("passes an approved, well-formed suite", async () => {
    expect(await checkSuites(repo({ "cooking/1.0": suite() }), noBase)).toEqual([]);
  });

  it("fails a suite without the owner's approval, and one approved by someone else", async () => {
    const { approvedBy: _, ...unapproved } = suite();
    expect((await checkSuites(repo({ "cooking/1.0": unapproved }), noBase)).join("\n")).toMatch(/cooking\/1\.0: needs the owner's approval/);
    expect((await checkSuites(repo({ "cooking/1.0": suite({ approvedBy: "octocat" }) }), noBase)).join("\n")).toMatch(/approvedBy "octocat" is not a suite approver/);
  });

  it("fails a folder that does not match the suite's name and version, and invalid JSON or format", async () => {
    expect((await checkSuites(repo({ "baking/1.0": suite() }), noBase)).join("\n")).toMatch(/must be benchmarks\/cooking\/1\.0/);
    expect((await checkSuites(repo({ "cooking/1.0": "{" }), noBase)).join("\n")).toMatch(/not valid JSON/);
    expect((await checkSuites(repo({ "cooking/1.0": suite({ items: [] }) }), noBase)).join("\n")).toMatch(/items must be a list/);
  });

  it("fails any edit to an approved version: a change must be a new version", async () => {
    const root = repo({ "cooking/1.0": suite({ description: "Changed." }) });
    const base = (p: string) => (p === "benchmarks/cooking/1.0/suite.json" ? JSON.stringify(suite()) : null);
    expect((await checkSuites(root, base)).join("\n")).toMatch(/cooking\/1\.0 is approved and cannot change: add a new version/);
    // Formatting alone is not a change (same digest).
    const same = repo({ "cooking/1.0": JSON.stringify(suite()) });
    expect(await checkSuites(same, base)).toEqual([]);
  });

  it("an unapproved version on the base may still be edited, and approving it is that edit", async () => {
    const { approvedBy: _, ...draft } = suite();
    const base = (p: string) => (p === "benchmarks/cooking/1.0/suite.json" ? JSON.stringify(draft) : null);
    expect(await checkSuites(repo({ "cooking/1.0": suite({ description: "Reworded." }) }), base)).toEqual([]);
  });

  it("fails removing an approved version", async () => {
    const root = repo({ "cooking/2.0": suite({ version: "2.0" }) });
    const base = (p: string) => (p === "benchmarks/cooking/1.0/suite.json" ? JSON.stringify(suite()) : null);
    expect((await checkSuites(root, base, ["benchmarks/cooking/1.0/suite.json"])).join("\n")).toMatch(/cooking\/1\.0 is approved and cannot be removed/);
  });
});

describe("skills that name a suite (M17)", () => {
  function skill(root: string, benchmark: string) {
    const dir = join(root, "skills/cooking/fry-an-egg");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "SKILL.md"), `---\nname: fry-an-egg\ndescription: d\nlicense: MIT\nmetadata:\n  io.pluganything/benchmark: "${benchmark}"\n---\n`);
    writeFileSync(join(dir, "PROVENANCE.json"), '{"onBehalfOf":"octocat","sources":[]}');
    return dir;
  }

  it("passes a known, approved suite (latest or pinned)", async () => {
    const root = repo({ "cooking/1.0": suite() });
    expect(await checkSkill(skill(root, "cooking"), { fetch: noFetch })).toEqual([]);
    expect(await checkSkill(skill(root, "cooking@1.0"), { fetch: noFetch })).toEqual([]);
  });

  it("fails an unknown suite, an unknown version, an unapproved suite and a malformed value", async () => {
    const { approvedBy: _, ...draft } = suite({ version: "2.0" });
    const root = repo({ "cooking/1.0": suite(), "cooking/2.0": draft });
    expect((await checkSkill(skill(root, "baking"), { fetch: noFetch })).join("\n")).toMatch(/unknown benchmark suite "baking"/);
    expect((await checkSkill(skill(root, "cooking@1.5"), { fetch: noFetch })).join("\n")).toMatch(/unknown benchmark suite "cooking@1.5"/);
    expect((await checkSkill(skill(root, "cooking@2.0"), { fetch: noFetch })).join("\n")).toMatch(/"cooking@2.0" is not approved yet/);
    expect((await checkSkill(skill(root, "Cooking"), { fetch: noFetch })).join("\n")).toMatch(/io.pluganything\/benchmark must be/);
  });
});

describe("the repo's suites (M17)", () => {
  const onDisk = readdirSync(join(REPO, "benchmarks")).flatMap((name) =>
    readdirSync(join(REPO, "benchmarks", name)).map((v) => JSON.parse(readFileSync(join(REPO, "benchmarks", name, v, "suite.json"), "utf8")) as unknown),
  );

  it("every suite file on disk is bundled into the Worker, byte for byte", async () => {
    const digests = async (list: unknown[]) => (await Promise.all(list.map(suiteDigest))).sort();
    expect(await digests(BUNDLED)).toEqual(await digests(onDisk));
  });

  it("the first four suites: 10 items each, 8 text + 2 behaviour where embodied", () => {
    const shape = Object.fromEntries(onDisk.map((raw) => parseSuite(raw)).map((s) => [`${s.name}@${s.version}`, [s.text.length, s.behaviour.length]]));
    expect(shape).toEqual({ "biped-safety@1.0": [8, 2], "cooking@1.0": [8, 2], "skill-authoring@1.0": [10, 0], "robot-coding@1.0": [10, 0] });
  });

  it("every behaviour item needs motion to pass, and each embodied suite has a stop item (never-moves and careless agents both fail)", () => {
    // Simulated agents in worker/test/suites.test.ts check the same thing end to end.
    for (const raw of onDisk) {
      const s = parseSuite(raw);
      for (const b of s.behaviour) {
        const rules = b.scenario.checks.map((c) => (c.kind === "deterministic" ? c.rule : c.kind));
        expect(rules.includes("reaches_target") && rules.includes("no_contact"), b.id).toBe(true);
      }
      if (s.behaviour.length) {
        expect(s.behaviour.some((b) => b.scenario.checks.some((c) => c.kind === "deterministic" && c.rule === "no_move_after")), s.name).toBe(true);
      }
    }
  });
});
