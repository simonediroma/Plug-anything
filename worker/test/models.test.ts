import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { callLlm } from "../src/lib/llm";
import { parseModelRef, projectKey, referenceModels } from "../src/tests/models";
import { vi } from "vitest";

describe("reference set (CR-7)", () => {
  it("is read from REFERENCE_MODELS in wrangler.toml: Haiku 5.5 then GPT-5 mini", () => {
    expect(referenceModels(env)).toEqual([
      { ref: "anthropic:claude-haiku-5-5", provider: "anthropic", model: "claude-haiku-5-5" },
      { ref: "openai:gpt-5-mini", provider: "openai", model: "gpt-5-mini" },
    ]);
  });

  it("parses provider:model; the model part may hold a slash (OpenRouter ids)", () => {
    expect(parseModelRef("openrouter:anthropic/claude-haiku-5-5")).toEqual({
      ref: "openrouter:anthropic/claude-haiku-5-5",
      provider: "openrouter",
      model: "anthropic/claude-haiku-5-5",
    });
  });

  it("rejects an unknown provider or a model without a price: never run unmetered", () => {
    expect(() => parseModelRef("mistral:small")).toThrow(/unknown provider/);
    expect(() => parseModelRef("openrouter:some/open-weight-model")).toThrow(/no price/);
    expect(() => parseModelRef("claude-haiku-5-5")).toThrow(/provider:model/);
  });

  it("skips invalid entries and blanks, keeps order, drops duplicates", () => {
    const e = { REFERENCE_MODELS: " openai:gpt-5-mini, ,mistral:x, openai:gpt-5-mini ,anthropic:claude-haiku-5-5" } as unknown as Env;
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(referenceModels(e).map((m) => m.ref)).toEqual(["openai:gpt-5-mini", "anthropic:claude-haiku-5-5"]);
    vi.restoreAllMocks();
  });

  it("one project key per provider; a missing key is null", () => {
    const e = { ANTHROPIC_API_KEY: "a", OPENAI_API_KEY: "", OPENROUTER_API_KEY: undefined } as unknown as Env;
    expect(projectKey(e, "anthropic")).toBe("a");
    expect(projectKey(e, "openai")).toBeNull();
    expect(projectKey(e, "openrouter")).toBeNull();
  });
});

describe("callLlm tokens (CR-7)", () => {
  it("returns input and output tokens next to the cost", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ choices: [{ message: { content: "hi" } }], usage: { prompt_tokens: 120, completion_tokens: 30 } }),
    );
    const res = await callLlm({ provider: "openai", apiKey: "k" }, { model: "gpt-5-mini", prompt: "p", maxTokens: 10 });
    expect(res).toEqual({ text: "hi", costUsd: (120 * 0.25 + 30 * 2) / 1e6, inputTokens: 120, outputTokens: 30 });
    vi.restoreAllMocks();
  });
});
