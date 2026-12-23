import { describe, expect, it } from "vitest";
import { generatePlan, type Ask } from "../src/tests/plan";

const good = JSON.stringify({ tasks: [1, 2, 3].map((n) => ({ prompt: `Task ${n}`, assertions: ["a", "b", "c"] })) });

// Replies in order; `cut` marks replies the provider stopped at the token cap.
function asker(...replies: { text: string; cut?: boolean }[]) {
  let i = 0;
  const calls: number[] = [];
  const ask: Ask = async (req) => {
    const r = replies[Math.min(i++, replies.length - 1)]!;
    calls.push(req.maxTokens);
    if (r.cut) req.onTruncated?.();
    return r.text;
  };
  return { ask, calls };
}

describe("generatePlan (CR-8 follow-up)", () => {
  it("an invalid plan is asked for once more, like the judge", async () => {
    const { ask, calls } = asker({ text: "no json here" }, { text: good });
    expect((await generatePlan(ask, "skill")).tasks).toHaveLength(3);
    expect(calls).toHaveLength(2);
  });

  it.each([
    [[{ text: '{"tasks":[{"prompt":"x"', cut: true }], "plan truncated at max tokens"],
    [[{ text: "SECRET_MODEL_TEXT without braces" }], "plan has no JSON"],
    [[{ text: JSON.stringify({ tasks: [{ prompt: "only one", assertions: ["a"] }] }) }], "plan JSON has wrong shape"],
  ])("after the retry, the error names the reason in our words, never the reply", async (replies, reason) => {
    const { ask, calls } = asker(...replies);
    const err = (await generatePlan(ask, "skill").catch((e) => e)) as Error;
    expect(calls).toHaveLength(2);
    expect(err.message).toBe(`generated plan is invalid: ${reason}`);
    expect(err.message).not.toMatch(/SECRET|only one/);
  });
});
