import { describe, expect, it } from "vitest";
import { judge } from "../src/tests/judge";

const task = { prompt: "Task", assertions: ["a", "b"] };
const ok = JSON.stringify({ results: [{ passed: true, evidence: "e" }, { passed: false, evidence: "e" }] });

function asker(...replies: string[]) {
  const prompts: string[] = [];
  let i = 0;
  const ask = async (req: { prompt: string }) => {
    prompts.push(req.prompt);
    return replies[Math.min(i++, replies.length - 1)]!;
  };
  return { ask, prompts };
}

describe("judge", () => {
  it("counts passed assertions and asks for short evidence", async () => {
    const { ask, prompts } = asker(ok);
    expect(await judge(ask, task, "out")).toBe(1);
    expect(prompts[0]).toMatch(/at most 15 words/);
  });

  it("asks once more when the reply is invalid", async () => {
    const { ask, prompts } = asker("not json", ok);
    expect(await judge(ask, task, "out")).toBe(1);
    expect(prompts).toHaveLength(2);
  });

  it.each([
    ["no JSON", "sorry"],
    ["1 result for 2 assertions", JSON.stringify({ results: [{ passed: true }] })],
    ["non-boolean passed", JSON.stringify({ results: [{ passed: "yes" }, { passed: true }] })],
  ])("fails after two invalid replies, saying why (%s) without the reply text", async (reason, reply) => {
    const { ask, prompts } = asker(reply);
    const err = await judge(ask, task, "out").catch((e: Error) => e);
    expect(prompts).toHaveLength(2);
    expect((err as Error).message).toBe(`judge reply is invalid: ${reason}`);
  });
});
