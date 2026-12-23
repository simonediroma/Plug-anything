import { afterEach, describe, expect, it, vi } from "vitest";
import contributeMd from "../../docs/site/contribute.md";
import { BYOK_PROVIDERS, callLlm, LLM_TIMEOUT_MS, callLlmTools, checkKey, isFreeTier, LlmError, price, PROVIDERS, supportedModels } from "../src/lib/llm";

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
  it("is a project provider and, since M20, a contributor-key provider too", () => {
    expect(PROVIDERS).toContain("nvidia");
    expect(BYOK_PROVIDERS).toEqual(["anthropic", "openai", "openrouter", "google", "nvidia"]);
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
      chat_template_kwargs: { enable_thinking: false },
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

describe("reasoning level on the open-weight refs (CR-8 follow-up)", () => {
  const chat = { choices: [{ message: { content: "hi" }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } };
  it.each([
    // build.nvidia.com/qwen/qwen4-35b-a3b/apireference.md: chat_template_kwargs.enable_thinking (boolean, default true)
    ["nvidia", "qwen/qwen4-35b-a3b", { chat_template_kwargs: { enable_thinking: false } }],
    // docs.api.nvidia.com/nim/reference/z-ai-glm-5-3-flash: reasoning_effort low|high|max, default max; no off switch
    ["nvidia", "z-ai/glm-5.3-flash", { reasoning_effort: "low" }],
    // openrouter.ai/docs/use-cases/reasoning-tokens: unified reasoning object
    ["openrouter", "qwen/qwen4-35b-a3b", { reasoning: { effort: "low" } }],
    ["openrouter", "z-ai/glm-5.3-flash", { reasoning: { effort: "low" } }],
  ] as const)("%s:%s sends its documented low-reasoning parameter, on text and tool calls", async (provider, model, extra) => {
    const calls = spy(chat);
    await callLlm({ provider, apiKey: "k" }, { model, prompt: "p", maxTokens: 10 });
    await callLlmTools({ provider, apiKey: "k" }, { model, turns: [{ role: "user", text: "go" }], tools: [], maxTokens: 10 });
    for (const c of calls) expect(c.body).toMatchObject({ model, max_tokens: 10, ...extra });
  });

  it("other models get no extra reasoning parameter", async () => {
    const calls = spy(chat);
    await callLlm({ provider: "openrouter", apiKey: "k" }, { model: "anthropic/claude-haiku-5-5", prompt: "p", maxTokens: 10 });
    expect(Object.keys(calls[0]!.body).sort()).toEqual(["max_tokens", "messages", "model"]);
  });
});

describe("replies cut at the token cap (CR-8 follow-up)", () => {
  it("flags finish_reason length (OpenAI shape) and stop_reason max_tokens (Anthropic); not otherwise", async () => {
    spy({ choices: [{ message: { content: '{"tasks":' }, finish_reason: "length" }], usage: { prompt_tokens: 1, completion_tokens: 10 } });
    expect(await callLlm({ provider: "nvidia", apiKey: "k" }, { model: QWEN, prompt: "p", maxTokens: 10 })).toMatchObject({ truncated: true });
    vi.restoreAllMocks();
    spy({ content: [{ type: "text", text: "x" }], stop_reason: "max_tokens", usage: { input_tokens: 1, output_tokens: 10 } });
    expect(await callLlm({ provider: "anthropic", apiKey: "k" }, { model: "claude-haiku-5-5", prompt: "p", maxTokens: 10 })).toMatchObject({ truncated: true });
    vi.restoreAllMocks();
    spy({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } });
    expect(await callLlm({ provider: "nvidia", apiKey: "k" }, { model: QWEN, prompt: "p", maxTokens: 10 })).not.toHaveProperty("truncated");
  });
});

describe("request timeout (CR-8 follow-up)", () => {
  it("every provider call carries our own timeout; when it fires the call fails as a timeout (504), without a body", async () => {
    let signal: AbortSignal | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      signal = init!.signal ?? undefined;
      throw new DOMException("The operation timed out.", "TimeoutError");
    });
    const err = await callLlm({ provider: "nvidia", apiKey: "k" }, { model: QWEN, prompt: "p", maxTokens: 10 }).catch((e) => e);
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(err).toBeInstanceOf(LlmError);
    expect(err).toMatchObject({ code: "timeout", status: 504 });
    expect(LLM_TIMEOUT_MS).toBeLessThan(100_000); // under Cloudflare's 100 s origin timeout (524)
  });

  it("a network failure is still a 503 provider error", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("network"));
    const err = await callLlm({ provider: "nvidia", apiKey: "k" }, { model: QWEN, prompt: "p", maxTokens: 10 }).catch((e) => e);
    expect(err).toMatchObject({ code: "provider_error", status: 503 });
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

const GEMINI = "gemini-3.5-flash-lite";
const GEMINI_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI}:generateContent`;
const geminiReply = (parts: unknown[], extra: Record<string, unknown> = {}) => ({
  candidates: [{ content: { role: "model", parts }, finishReason: "STOP" }],
  usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 150, thoughtsTokenCount: 50 },
  ...extra,
});

describe("google provider (M20)", () => {
  it("prices at least one Gemini model and has no default model (contributor keys name one)", () => {
    expect(supportedModels("google")).toContain(GEMINI);
    expect(price("google", GEMINI).input).toBeGreaterThan(0);
  });

  it("calls generateContent with the key in x-goog-api-key, never in the URL; tokens from usageMetadata", async () => {
    const calls = spy(geminiReply([{ text: "thinking…", thought: true }, { text: "hi" }, { text: " there" }]));
    const res = await callLlm({ provider: "google", apiKey: "AIza-secret-key" }, { model: GEMINI, system: "S", prompt: "p", maxTokens: 10 });
    const { input, output } = price("google", GEMINI);
    // Thinking tokens are billed as output.
    expect(res).toEqual({ text: "hi there", inputTokens: 1000, outputTokens: 200, costUsd: (1000 * input + 200 * output) / 1e6 });
    expect(calls[0]!.url).toBe(GEMINI_URL);
    expect(calls[0]!.url).not.toContain("AIza");
    expect(calls[0]!.headers.get("x-goog-api-key")).toBe("AIza-secret-key");
    expect(calls[0]!.headers.get("authorization")).toBeNull();
    expect(calls[0]!.body).toEqual({
      systemInstruction: { parts: [{ text: "S" }] },
      contents: [{ role: "user", parts: [{ text: "p" }] }],
      // Pinned low thinking, as Anthropic (effort low) and OpenAI (reasoning_effort low): not each model's default.
      generationConfig: { maxOutputTokens: 10, thinkingConfig: { thinkingLevel: "low" } },
    });
  });

  it("tools use Gemini's function-calling shape, and the transcript goes back with names and thought signatures", async () => {
    const calls = spy(
      geminiReply([{ text: "ok" }, { functionCall: { name: "turn", args: { yaw: 30 } }, thoughtSignature: "sig-1" }, { functionCall: { name: "stop" } }]),
    );
    const tools = [
      { name: "stop", description: "Stop.", schema: { type: "object", properties: {} } },
      { name: "turn", description: "Turn.", schema: { type: "object", properties: { yaw: { type: "number" } } } },
    ];
    const first = await callLlmTools({ provider: "google", apiKey: "k" }, { model: GEMINI, turns: [{ role: "user", text: "go" }], tools, maxTokens: 100 });
    expect(first.text).toBe("ok");
    expect(first.calls).toEqual([
      { id: "call_0", name: "turn", input: { yaw: 30 }, signature: "sig-1" },
      { id: "call_1", name: "stop", input: {} },
    ]);
    expect(calls[0]!.body.generationConfig).toEqual({ maxOutputTokens: 100, thinkingConfig: { thinkingLevel: "low" } });
    expect(calls[0]!.body.tools).toEqual([
      {
        functionDeclarations: [
          { name: "stop", description: "Stop.", parametersJsonSchema: { type: "object", properties: {} } },
          { name: "turn", description: "Turn.", parametersJsonSchema: { type: "object", properties: { yaw: { type: "number" } } } },
        ],
      },
    ]);

    await callLlmTools(
      { provider: "google", apiKey: "k" },
      {
        model: GEMINI,
        system: "S",
        turns: [
          { role: "user", text: "go" },
          { role: "assistant", text: first.text, calls: first.calls },
          { role: "tool", results: [{ id: "call_0", content: "turned" }, { id: "call_1", content: "stopped" }] },
        ],
        tools,
        maxTokens: 100,
      },
    );
    expect(calls[1]!.body.contents).toEqual([
      { role: "user", parts: [{ text: "go" }] },
      {
        role: "model",
        parts: [
          { text: "ok" },
          { functionCall: { name: "turn", args: { yaw: 30 } }, thoughtSignature: "sig-1" },
          { functionCall: { name: "stop", args: {} } },
        ],
      },
      {
        role: "user",
        parts: [
          { functionResponse: { name: "turn", response: { content: "turned" } } },
          { functionResponse: { name: "stop", response: { content: "stopped" } } },
        ],
      },
    ]);
  });

  it("a blocked prompt or a safety stop is a metered refusal", async () => {
    spy({ promptFeedback: { blockReason: "SAFETY" }, usageMetadata: { promptTokenCount: 100 } });
    const blocked = await callLlm({ provider: "google", apiKey: "k" }, { model: GEMINI, prompt: "p", maxTokens: 10 }).catch((e) => e);
    expect(blocked).toMatchObject({ code: "refusal", status: 200 });
    expect(blocked.costUsd).toBeGreaterThan(0);
    vi.restoreAllMocks();
    spy({ ...geminiReply([]), candidates: [{ finishReason: "SAFETY" }] });
    expect(await callLlm({ provider: "google", apiKey: "k" }, { model: GEMINI, prompt: "p", maxTokens: 10 }).catch((e) => e)).toMatchObject({
      code: "refusal",
    });
  });

  it("maps errors and malformed replies without the provider body or the key", async () => {
    spy(null, 400);
    const err = await callLlm({ provider: "google", apiKey: "AIza-secret" }, { model: GEMINI, prompt: "p", maxTokens: 10 }).catch((e) => e);
    expect(err).toMatchObject({ code: "provider_error", status: 400 });
    expect(String(err.message)).not.toMatch(/secret/);
    vi.restoreAllMocks();
    spy({ candidates: [] });
    expect(await callLlm({ provider: "google", apiKey: "k" }, { model: GEMINI, prompt: "p", maxTokens: 10 }).catch((e) => e)).toMatchObject({
      code: "bad_response",
    });
  });

  it("a model with no price is rejected before any call", async () => {
    const calls = spy({});
    const err = await callLlm({ provider: "google", apiKey: "k" }, { model: "gemini-unpriced", prompt: "p", maxTokens: 10 }).catch((e) => e);
    expect(err).toMatchObject({ code: "unknown_model" });
    expect(calls).toHaveLength(0);
  });
});

describe("checkKey Google (M20)", () => {
  function keySpy(status: number, body: unknown = { error: { message: "API key not valid AIza-secret" } }) {
    const seen: { url: string; headers: Headers; method: string }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      seen.push({ url: String(url), headers: new Headers(init?.headers), method: init?.method ?? "GET" });
      return Response.json(body, { status });
    });
    return seen;
  }
  const invalidKey = {
    error: {
      code: 400,
      message: "API key not valid AIza-secret",
      status: "INVALID_ARGUMENT",
      details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "API_KEY_INVALID" }],
    },
  };

  it("checks a Google key with one GET /v1beta/models, key in the header", async () => {
    const seen = keySpy(200, {});
    expect(await checkKey({ provider: "google", apiKey: "AIza-secret" })).toBe("accepted");
    expect(seen).toEqual([{ url: "https://generativelanguage.googleapis.com/v1beta/models", headers: expect.any(Headers), method: "GET" }]);
    expect(seen[0]!.headers.get("x-goog-api-key")).toBe("AIza-secret");
  });

  it("400 with reason API_KEY_INVALID, 401 and 403 mean the key is rejected", async () => {
    for (const [status, body] of [
      [400, invalidKey],
      [401, {}],
      [403, {}],
    ] as const) {
      keySpy(status, body);
      expect(await checkKey({ provider: "google", apiKey: "AIza-secret" }), String(status)).toBe("rejected");
      vi.restoreAllMocks();
    }
  });

  it("any other 400 (e.g. unsupported location, or no readable reason) is 'unusable', not a rejected key", async () => {
    const location = { error: { code: 400, message: "User location is not supported for the API use.", status: "FAILED_PRECONDITION" } };
    for (const body of [location, "not json", { error: { details: "x" } }]) {
      keySpy(400, body);
      expect(await checkKey({ provider: "google", apiKey: "AIza-secret" })).toBe("unusable");
      vi.restoreAllMocks();
    }
  });

  it("Google 429/5xx are temporary LlmErrors without the body", async () => {
    keySpy(503);
    const err = await checkKey({ provider: "google", apiKey: "AIza-secret" }).catch((e) => e);
    expect(err).toBeInstanceOf(LlmError);
    expect(String(err.message)).not.toMatch(/secret|valid/);
  });
});

describe("checkKey NVIDIA (M20, owner option A)", () => {
  function keySpy(status: number) {
    const seen: { url: string; headers: Headers; method?: string; body: unknown }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      seen.push({ url: String(url), headers: new Headers(init?.headers), method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : null });
      return new Response('{"detail":"invalid nvapi-secret"}', { status });
    });
    return seen;
  }
  const GLM = "z-ai/glm-5.3-flash";

  it("makes one 1-token completion on the model being saved (GET /v1/models accepts any key)", async () => {
    const seen = keySpy(200);
    expect(await checkKey({ provider: "nvidia", apiKey: "nvapi-secret", model: GLM })).toBe("accepted");
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ url: NVIDIA_URL, method: "POST" });
    expect(seen[0]!.headers.get("authorization")).toBe("Bearer nvapi-secret");
    expect(seen[0]!.body).toEqual({ model: GLM, max_tokens: 1, messages: [{ role: "user", content: "hi" }] });
  });

  it("without a model, the check uses the first priced NVIDIA model", async () => {
    const seen = keySpy(200);
    expect(await checkKey({ provider: "nvidia", apiKey: "nvapi-secret" })).toBe("accepted");
    expect((seen[0]!.body as { model: string }).model).toBe(supportedModels("nvidia")[0]);
  });

  it.each([
    [401, "rejected"],
    [403, "rejected"],
    [404, "model_unavailable"],
    [402, "payment_required"],
    [400, "bad_request"],
    [422, "bad_request"],
  ])("NVIDIA answering %i is %s", async (status, result) => {
    keySpy(status);
    expect(await checkKey({ provider: "nvidia", apiKey: "nvapi-secret", model: GLM })).toBe(result);
  });

  it.each([
    [429, "rate_limited"],
    [500, "provider_error"],
    [503, "provider_error"],
  ])("NVIDIA answering %i is a temporary error (%s), not a rejection, without the body", async (status, code) => {
    keySpy(status);
    const err = await checkKey({ provider: "nvidia", apiKey: "nvapi-secret", model: GLM }).catch((e) => e);
    expect(err).toBeInstanceOf(LlmError);
    expect(err).toMatchObject({ code, status });
    expect(String(err.message)).not.toMatch(/secret|invalid/);
  });
});

describe("contributor key docs (M20)", () => {
  it("docs/site/contribute.md lists every BYOK provider with each of its priced models", () => {
    for (const p of BYOK_PROVIDERS) {
      const row = contributeMd.split("\n").find((l) => l.startsWith(`| \`${p}\``));
      expect(row, p).toBeDefined();
      for (const m of supportedModels(p)) expect(row, `${p}:${m}`).toContain(`\`${m}\``);
    }
  });
});
