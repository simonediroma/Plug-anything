import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { callLlm } from "../src/lib/llm";
import { parseModelRef, projectKey, referenceFallbacks, referenceModels } from "../src/tests/models";
import { vi } from "vitest";
import wranglerToml from "../../wrangler.toml?raw";

// The public values, read from wrangler.toml itself (the test env pins REFERENCE_MODELS to the M16 pair).
const tomlVar = (name: string) => wranglerToml.match(new RegExp(`^${name} = "([^"]*)"`, "m"))?.[1];

describe("reference set (CR-7)", () => {
  it("is read from REFERENCE_MODELS (test env: Haiku 5.5 then GPT-5 mini)", () => {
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
    const e = { ANTHROPIC_API_KEY: "a", OPENAI_API_KEY: "", OPENROUTER_API_KEY: undefined, NVIDIA_API_KEY: "nv" } as unknown as Env;
    expect(projectKey(e, "anthropic")).toBe("a");
    expect(projectKey(e, "openai")).toBeNull();
    expect(projectKey(e, "openrouter")).toBeNull();
    expect(projectKey(e, "nvidia")).toBe("nv");
  });

  it("google has no project key: Gemini runs only on a contributor's key (M20, CR-8)", () => {
    const e = { GEMINI_API_KEY: "g", GOOGLE_API_KEY: "g" } as unknown as Env;
    expect(projectKey(e, "google")).toBeNull();
  });
});

describe("open-weight reference set (CR-8)", () => {
  const publicEnv = { REFERENCE_MODELS: tomlVar("REFERENCE_MODELS"), REFERENCE_FALLBACKS: tomlVar("REFERENCE_FALLBACKS") } as unknown as Env;

  it("wrangler.toml: two priced nvidia refs from different model families", () => {
    const set = referenceModels(publicEnv);
    expect(set).toHaveLength(2);
    expect(set.every((m) => m.provider === "nvidia")).toBe(true);
    const families = set.map((m) => m.model.split("/")[0]);
    expect(new Set(families).size).toBe(2);
  });

  it("wrangler.toml: each one falls back to the same model on OpenRouter", () => {
    const fallbacks = referenceFallbacks(publicEnv);
    for (const m of referenceModels(publicEnv)) {
      expect(fallbacks.get(m.ref)).toEqual({ ref: `openrouter:${m.model}`, provider: "openrouter", model: m.model });
    }
  });

  it("REFERENCE_FALLBACKS: ref=ref pairs; invalid pairs dropped with a log line", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const e = {
      REFERENCE_FALLBACKS:
        " nvidia:qwen/qwen4-35b-a3b = openrouter:qwen/qwen4-35b-a3b , ,nvidia:z-ai/glm-5.3-flash,mistral:x=openrouter:qwen/qwen4-35b-a3b,nvidia:z-ai/glm-5.3-flash=openrouter:unpriced/model",
    } as unknown as Env;
    const map = referenceFallbacks(e);
    expect([...map.keys()]).toEqual(["nvidia:qwen/qwen4-35b-a3b"]);
    expect(map.get("nvidia:qwen/qwen4-35b-a3b")?.ref).toBe("openrouter:qwen/qwen4-35b-a3b");
    expect(log).toHaveBeenCalledTimes(3);
    expect(referenceFallbacks({} as Env).size).toBe(0);
    vi.restoreAllMocks();
  });

  it("REFERENCE_FALLBACKS: both sides must name the same model; a duplicate is dropped (first wins), never last-wins", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const e = {
      REFERENCE_FALLBACKS: [
        "nvidia:qwen/qwen4-35b-a3b=openrouter:z-ai/glm-5.3-flash",
        "nvidia:z-ai/glm-5.3-flash=openrouter:z-ai/glm-5.3-flash",
        "nvidia:z-ai/glm-5.3-flash=openrouter:z-ai/glm-5.3-flash",
      ].join(","),
    } as unknown as Env;
    const map = referenceFallbacks(e);
    expect([...map.entries()].map(([k, v]) => `${k}=${v.ref}`)).toEqual(["nvidia:z-ai/glm-5.3-flash=openrouter:z-ai/glm-5.3-flash"]);
    expect(log.mock.calls.map((c) => (c[1] as { error: string }).error)).toEqual([
      "fallback must be the same model: nvidia:qwen/qwen4-35b-a3b=openrouter:z-ai/glm-5.3-flash",
      "duplicate fallback for nvidia:z-ai/glm-5.3-flash",
    ]);
    vi.restoreAllMocks();
  });

  it("the test env pins REFERENCE_FALLBACKS empty, like REFERENCE_MODELS", () => {
    expect(referenceFallbacks(env).size).toBe(0);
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
