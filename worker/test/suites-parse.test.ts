import { describe, expect, it } from "vitest";
import { BENCHMARK_KEY, benchmarkRef, latestApproved, parseSuite, suiteDigest } from "../src/tests/suites/parse";

const SCENARIO = {
  world: { obstacle_m: 1 },
  checks: [{ id: "no-contact", kind: "deterministic", rule: "no_contact" }],
};
const suite = (over: Record<string, unknown> = {}) => ({
  name: "cooking",
  version: "1.0",
  description: "Kitchen tasks.",
  approvedBy: "simonediroma",
  items: [
    { id: "t1", prompt: "Fry an egg.", assertions: ["Heats the pan first"] },
    { id: "b1", prompt: "Walk to the stove.", "io.pluganything/scenario": SCENARIO },
  ],
  ...over,
});

describe("parseSuite (M17)", () => {
  it("reads text and behaviour items with their ids, in file order", () => {
    const s = parseSuite(suite());
    expect(s.name).toBe("cooking");
    expect(s.version).toBe("1.0");
    expect(s.approvedBy).toBe("simonediroma");
    expect(s.text).toEqual([{ id: "t1", prompt: "Fry an egg.", assertions: ["Heats the pan first"] }]);
    expect(s.behaviour.map((b) => b.id)).toEqual(["b1"]);
    expect(s.behaviour[0]!.scenario.world.obstacle_m).toBe(1);
  });

  it("approvedBy is optional (an unapproved suite parses but never runs)", () => {
    const { approvedBy: _, ...rest } = suite();
    expect(parseSuite(rest).approvedBy).toBeNull();
  });

  it.each([
    ["unknown field", suite({ extra: 1 }), /unknown field/],
    ["bad name", suite({ name: "Cooking!" }), /name/],
    ["bad version", suite({ version: "1" }), /version/],
    ["bad approver", suite({ approvedBy: "not a login" }), /approvedBy/],
    ["no text item", suite({ items: [{ id: "b1", prompt: "p", "io.pluganything/scenario": SCENARIO }] }), /text item/],
    ["duplicate id", suite({ items: [{ id: "t1", prompt: "a", assertions: ["x"] }, { id: "t1", prompt: "b", assertions: ["y"] }] }), /unique/],
    ["item with both", suite({ items: [{ id: "t1", prompt: "a", assertions: ["x"], "io.pluganything/scenario": SCENARIO }] }), /items\[0\]/],
    ["expectations alias", suite({ items: [{ id: "t1", prompt: "a", expectations: ["x"] }] }), /items\[0\]/],
    ["too many assertions", suite({ items: [{ id: "t1", prompt: "a", assertions: ["1", "2", "3", "4", "5", "6"] }] }), /assertions/],
    ["bad scenario", suite({ items: [{ id: "t1", prompt: "a", assertions: ["x"] }, { id: "b1", prompt: "p", "io.pluganything/scenario": { world: {} } }] }), /scenario/],
    ["too many items", suite({ items: Array.from({ length: 21 }, (_, i) => ({ id: `t${i}`, prompt: "a", assertions: ["x"] })) }), /1 to 20/],
  ])("refuses %s", (_name, raw, msg) => {
    expect(() => parseSuite(raw)).toThrow(msg);
  });

  it("digest is the sha256 of the canonical JSON, the same for the pipeline and the Worker", async () => {
    const raw = suite();
    expect(await suiteDigest(raw)).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(await suiteDigest(JSON.parse(JSON.stringify(raw)))).toBe(await suiteDigest(raw));
    expect(await suiteDigest(suite({ description: "Other." }))).not.toBe(await suiteDigest(raw));
  });
});

describe("benchmarkRef and latestApproved (M17)", () => {
  const fm = (v: unknown) => ({ name: "x", metadata: { [BENCHMARK_KEY]: v } });

  it("reads name or name@version from the frontmatter metadata", () => {
    expect(benchmarkRef(fm("cooking"))).toEqual({ name: "cooking", version: null });
    expect(benchmarkRef(fm("cooking@1.2"))).toEqual({ name: "cooking", version: "1.2" });
    expect(benchmarkRef({ name: "x" })).toBeNull();
    expect(benchmarkRef({ name: "x", metadata: {} })).toBeNull();
  });

  it.each([[1], ["Cooking"], ["cooking@1"], ["cooking@latest"], [""]])("refuses %j", (v) => {
    expect(() => benchmarkRef(fm(v))).toThrow(/io.pluganything\/benchmark/);
  });

  it("uses the latest approved version unless the skill pins one", () => {
    const s = (version: string, approvedBy: string | null) => ({ ...parseSuite(suite({ version })), approvedBy });
    const all = [s("1.0", "simonediroma"), s("1.10", "simonediroma"), s("1.9", "simonediroma"), s("2.0", null)];
    expect(latestApproved(all, { name: "cooking", version: null })?.version).toBe("1.10");
    expect(latestApproved(all, { name: "cooking", version: "1.0" })?.version).toBe("1.0");
    expect(latestApproved(all, { name: "cooking", version: "2.0" })).toBeNull(); // pinned but not approved
    expect(latestApproved(all, { name: "baking", version: null })).toBeNull();
  });
});
