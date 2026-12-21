import { afterEach, describe, expect, it, vi } from "vitest";
import { BYOK_PROVIDERS, callLlm, callLlmTools, isFreeTier, LlmError, price, PROVIDERS, supportedModels } from "../src/lib/llm";

const NVIDIA_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
const QWEN = "qwen/qwen4-35b-a3b";

function spy(reply: unknown, status = 200) {
  const calls: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    calls.push({ url: String(url), headers: new Headers(init!.headers), body: JSON.parse(String(init!.body)) });
    return status === 200 ? Response.json(reply) : new Response("provider secret detail", { status });
  });
  return calls;
}

afterEach(() => vi.restoreAllMocks());

describe("nvidia provider (CR-8)", () => {
  it("is a project provider; the BYOK list still holds only the three M8 providers", () => {
    expect(PROVIDERS).toContain("nvidia");
    expect(BYOK_PROVIDERS).toEqual(["anthropic", "openai", "openrouter"]);
  });

  it("calls NVIDIA's OpenAI-compatible endpoint with the key; returns tokens and a free-tier cost of 0", async () => {
    const calls = spy({ choices: [{ message: { content: "hi" } }], usage: { prompt_tokens: 120, completion_tokens: 30 } });
    const res = await callLlm({ provider: "nvidia", apiKey: "nvapi-test" }, { model: QWEN, system: "S", prompt: "p", maxTokens: 10 });
    expect(res).toEqual({ text: "hi", costUsd: 0, inputTokens: 120, outputTokens: 30 });
    expect(calls[0]!.url).toBe(NVIDIA_URL);
    expect(calls[0]!.headers.get("authorization")).toBe("Bearer nvapi-test");
    expect(calls[0]!.body).toEqual({
      model: QWEN,
      max_tokens: 10,
      messages: [
        { role: "system", content: "S" },
        { role: "user", content: "p" },
      ],
    });
  });

  it("tools use the same OpenAI shape", async () => {
    const calls = spy({
      choices: [{ message: { content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "stop", arguments: "{}" } }] } }],
      usage: { prompt_tokens: 50, completion_tokens: 5 },
    });
    const tools = [{ name: "stop", description: "Stop.", schema: { type: "object", properties: {} } }];
    const res = await callLlmTools(
      { provider: "nvidia", apiKey: "k" },
      { model: QWEN, turns: [{ role: "user", text: "go" }], tools, maxTokens: 100 },
    );
    expect(res).toEqual({ text: "", calls: [{ id: "c1", name: "stop", input: {} }], costUsd: 0, inputTokens: 50, outputTokens: 5 });
    expect(calls[0]!.url).toBe(NVIDIA_URL);
    expect(calls[0]!.body.tools).toEqual([{ type: "function", function: { name: "stop", description: "Stop.", parameters: { type: "object", properties: {} } } }]);
  });

  it("maps a refusal status without the provider body or the key", async () => {
    spy(null, 403);
    const err = await callLlm({ provider: "nvidia", apiKey: "nvapi-secret" }, { model: QWEN, prompt: "p", maxTokens: 10 }).catch((e) => e);
    expect(err).toBeInstanceOf(LlmError);
    expect(err.status).toBe(403);
    expect(String(err.message)).not.toMatch(/secret/);
  });

  it("a model with no price is still rejected, before any call", async () => {
    const calls = spy({});
    const err = await callLlm({ provider: "nvidia", apiKey: "k" }, { model: "meta/unpriced", prompt: "p", maxTokens: 10 }).catch((e) => e);
    expect(err).toMatchObject({ code: "unknown_model" });
    expect(calls).toHaveLength(0);
  });
});

describe("prices (CR-8)", () => {
  it("a zero price only with freeTier, and freeTier only with a zero price", () => {
    for (const p of PROVIDERS) {
      for (const m of supportedModels(p)) {
        const { input, output, freeTier } = price(p, m);
        expect(freeTier === true, `${p}:${m}`).toBe(input === 0 && output === 0);
      }
    }
  });

  it("isFreeTier reads a provider:model ref; unknown or unpriced refs are not free", () => {
    expect(isFreeTier(`nvidia:${QWEN}`)).toBe(true);
    expect(isFreeTier(`openrouter:${QWEN}`)).toBe(false);
    expect(isFreeTier("anthropic:claude-haiku-5-5")).toBe(false);
    expect(isFreeTier("nvidia:meta/unpriced")).toBe(false);
    expect(isFreeTier("mistral:x")).toBe(false);
  });
});
