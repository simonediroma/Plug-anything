import { describe, expect, it } from "vitest";
import { CANDIDATES, generateIndependentPlan, skillCategory } from "../src/tests/independent";

const SKILL = { id: "cooking/fry-an-egg", description: "Fry an egg.", skillText: "---\nname: fry-an-egg\n---\nBODY_MARKER use butter" };
const candidates = (n = CANDIDATES) => JSON.stringify({ tasks: Array.from({ length: n }, (_, i) => ({ prompt: `Task ${i}`, assertions: ["a", "b"] })) });
const verdicts = (...v: [boolean, boolean][]) => JSON.stringify({ results: v.map(([verbatim, checkable]) => ({ verbatim, checkable })) });

function asker(...replies: string[]) {
  const reqs: { system?: string; prompt: string }[] = [];
  let i = 0;
  const ask = async (req: { system?: string; prompt: string }) => {
    reqs.push(req);
    return replies[Math.min(i++, replies.length - 1)]!;
  };
  return { ask, reqs };
}

describe("independent tasks (CR-7, owner decision: description + category)", () => {
  it("category is the id path without the skill name; an imported skill's owner is not a category", () => {
    expect(skillCategory("cooking/fry-an-egg")).toBe("cooking");
    expect(skillCategory("imported/acme/brew-tea")).toBe("");
    expect(skillCategory("imported/acme/cooking/brew-tea")).toBe("cooking");
    expect(skillCategory("solo")).toBe("");
  });

  it("an imported skill is described as category general, never its GitHub owner", async () => {
    const { ask, reqs } = asker(candidates(), verdicts([false, true], [false, true], [false, true], [false, true], [false, true]));
    await generateIndependentPlan(ask, { ...SKILL, id: "imported/acme/fry-an-egg" });
    expect(reqs[0]!.prompt).toContain("<category>\ngeneral\n</category>");
    expect(reqs[0]!.prompt).not.toContain("acme");
  });

  it("generates from description + category only: the body never reaches the generator", async () => {
    const { ask, reqs } = asker(candidates(), verdicts([false, true], [false, true], [false, true], [false, true], [false, true]));
    const plan = await generateIndependentPlan(ask, SKILL);
    expect(reqs[0]!.prompt).toContain("Fry an egg.");
    expect(reqs[0]!.prompt).toContain("cooking");
    expect(reqs[0]!.prompt).not.toContain("BODY_MARKER");
    expect(plan).toMatchObject({ source: "independent", material: "description+category", rejected: [] });
    expect(plan.tasks.map((t) => t.prompt)).toEqual(["Task 0", "Task 1", "Task 2"]);
  });

  it("the verifier reads the skill as untrusted data and rejects verbatim or uncheckable tasks", async () => {
    const { ask, reqs } = asker(candidates(), verdicts([true, true], [false, false], [false, true], [false, true], [false, true]));
    const plan = await generateIndependentPlan(ask, SKILL);
    expect(reqs[1]!.system).toMatch(/untrusted/i);
    expect(reqs[1]!.prompt).toMatch(/<skill>[\s\S]*BODY_MARKER[\s\S]*<\/skill>/);
    expect(plan.tasks.map((t) => t.prompt)).toEqual(["Task 2", "Task 3", "Task 4"]);
    expect(plan.rejected).toEqual([
      { prompt: "Task 0", reason: "answered verbatim by the skill" },
      { prompt: "Task 1", reason: "not checkable" },
    ]);
  });

  it("fewer than 3 tasks left is an error (the caller falls back to a full plan from the skill)", async () => {
    await expect(
      generateIndependentPlan(asker(candidates(), verdicts([true, true], [true, true], [true, true], [false, true], [false, true])).ask, SKILL),
    ).rejects.toThrow(/only 2 independent tasks passed the verifier/);
    await expect(
      generateIndependentPlan(asker(candidates(), verdicts([true, true], [true, true], [true, true], [true, true], [true, true])).ask, SKILL),
    ).rejects.toThrow(/only 0 independent tasks passed the verifier/);
  });

  it("asks the verifier once more on an invalid reply; every call goes through the metered ask", async () => {
    const { ask, reqs } = asker(candidates(), "nope", verdicts([false, true], [false, true], [false, true], [false, true], [false, true]));
    const plan = await generateIndependentPlan(ask, SKILL);
    expect(reqs).toHaveLength(3);
    expect(plan.tasks).toHaveLength(3);
    await expect(generateIndependentPlan(asker(candidates(), "SECRET", "SECRET").ask, SKILL)).rejects.toThrow(/verifier reply is invalid: no JSON$/);
  });

  it("an invalid candidate list is an error", async () => {
    await expect(generateIndependentPlan(asker('{"tasks":[]}').ask, SKILL)).rejects.toThrow(/independent tasks are invalid/);
  });
});
