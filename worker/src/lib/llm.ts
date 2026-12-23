// Provider calls via fetch, no SDKs. Project keys: every provider below but google (M7, M16, CR-8; tests/models.ts);
// contributor keys (BYOK, M8): BYOK_PROVIDERS (google and nvidia since M20).

export const PROVIDERS = ["anthropic", "openai", "openrouter", "nvidia", "google"] as const;
export type Provider = (typeof PROVIDERS)[number];
export const BYOK_PROVIDERS = ["anthropic", "openai", "openrouter", "google", "nvidia"] as const satisfies readonly Provider[];
export type ByokProvider = (typeof BYOK_PROVIDERS)[number];
export type Credential = { provider: Provider; apiKey: string };
// freeTier (CR-8): a zero price is allowed only for a model served on a free tier, declared next to its scores.
type Price = { input: number; output: number; freeTier?: true };

// USD per million tokens (input, output), per provider. A model without a price cannot be tested: spend must be measurable.
// Open-weight models (CR-8), checked against GET /v1/models on NVIDIA and OpenRouter on 2026-12-21: NVIDIA's API is
// a free trial tier; OpenRouter prices are its catalog's per-token prices × 1e6.
const PRICES: Record<Provider, Record<string, Price>> = {
  anthropic: { "claude-haiku-5-5": { input: 0.1, output: 0.5 } },
  openai: { "gpt-5-mini": { input: 0.25, output: 2 } },
  openrouter: {
    "anthropic/claude-haiku-5-5": { input: 0.1, output: 0.5 },
    "qwen/qwen4-35b-a3b": { input: 0.02, output: 0.15 },
    "z-ai/glm-5.3-flash": { input: 0.042, output: 0.184 },
  },
  nvidia: {
    "qwen/qwen4-35b-a3b": { input: 0, output: 0, freeTier: true },
    "z-ai/glm-5.3-flash": { input: 0, output: 0, freeTier: true },
  },
  // Gemini API paid tier, prompts ≤ 200k tokens, output price includes thinking (aistudio.google.com/docs/pricing,
  // 2026-12-21). Stable Flash-Lite models only: the Flash prices change on 2027-01-01.
  google: {
    "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
    "gemini-3.1-flash-lite": { input: 0.25, output: 1.5 },
  },
};

export function isProvider(v: unknown): v is Provider {
  return typeof v === "string" && (PROVIDERS as readonly string[]).includes(v);
}

export function isByokProvider(v: unknown): v is ByokProvider {
  return typeof v === "string" && (BYOK_PROVIDERS as readonly string[]).includes(v);
}

// A `provider:model` ref priced at 0 on a free tier; anything unknown or unpriced is not free.
export function isFreeTier(ref: string): boolean {
  const i = ref.indexOf(":");
  const provider = ref.slice(0, i);
  const model = ref.slice(i + 1);
  return i > 0 && isProvider(provider) && supportsModel(provider, model) && PRICES[provider][model]!.freeTier === true;
}

export function supportsModel(provider: Provider, model: string): boolean {
  return Object.hasOwn(PRICES[provider], model);
}

// Model of a BYOK run when the contributor named none: the reference TEST_MODEL as this provider names it, if it serves it.
export function defaultModel(provider: Provider, testModel: string): string | null {
  const model = provider === "openrouter" ? `anthropic/${testModel}` : testModel;
  return supportsModel(provider, model) ? model : null;
}

export type LlmRequest = { model: string; system?: string; prompt: string; maxTokens: number };
// Tokens as the provider billed them (CR-7: the token cost of a skill is shown next to its score).
// truncated (CR-8 follow-up): the provider stopped the reply at maxTokens, so a short or broken reply is our cap, not
// the model's answer. Present only when true.
export type Usage = { costUsd: number; inputTokens: number; outputTokens: number; truncated?: true };
const cut = (yes: boolean) => (yes ? { truncated: true as const } : {});
export type LlmResult = { text: string } & Usage;

// Mapped provider failure: carries an HTTP status and a code, never the provider's body or our key.
export class LlmError extends Error {
  constructor(
    readonly code: "provider_error" | "rate_limited" | "refusal" | "bad_response" | "unknown_model" | "timeout",
    readonly status: number,
    readonly costUsd = 0,
  ) {
    super(`LLM call failed: ${code} (${status})`);
  }
  get retryable(): boolean {
    return this.status === 429 || this.status >= 500;
  }
}

export function price(provider: Provider, model: string): Price {
  if (!supportsModel(provider, model)) throw new LlmError("unknown_model", 0);
  return PRICES[provider][model]!;
}

export function costOf(provider: Provider, model: string, inputTokens: number, outputTokens: number): number {
  const p = price(provider, model);
  return (inputTokens * p.input + outputTokens * p.output) / 1_000_000;
}

export async function callLlm(cred: Credential, req: LlmRequest): Promise<LlmResult> {
  price(cred.provider, req.model);
  if (cred.provider === "anthropic") return callAnthropic(cred.apiKey, req);
  if (cred.provider === "google") return callGemini(cred.apiKey, req);
  return callChatCompletions(cred.provider, cred.apiKey, req);
}

// Mapped HTTP failures: never the provider's body or our key.
// Our own limit per provider call, under Cloudflare's 100 s origin timeout (a 524 from a proxied provider such as
// NVIDIA): a call that hangs fails as a timeout (504) instead of holding the queue consumer.
export const LLM_TIMEOUT_MS = 90_000;

async function post(url: string, headers: Record<string, string>, body: unknown): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
    });
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw timedOut ? new LlmError("timeout", 504) : new LlmError("provider_error", 503);
  }
  if (!res.ok) {
    await res.body?.cancel();
    throw new LlmError(res.status === 429 ? "rate_limited" : "provider_error", res.status);
  }
  return res.json().catch(() => null);
}

type AnthropicBlock = { type: string; text?: string; id?: string; name?: string; input?: unknown };

async function postAnthropic(
  apiKey: string,
  model: string,
  body: Record<string, unknown>,
): Promise<{ content: AnthropicBlock[] } & Usage> {
  const data = (await post(
    "https://api.anthropic.com/v1/messages",
    { "x-api-key": apiKey, "anthropic-version": "2026-10-21" },
    // Low effort keeps measured tests cheap; thinking tokens are billed as output.
    { model, output_config: { effort: "low" }, ...body },
  )) as { content?: AnthropicBlock[]; stop_reason?: string; usage?: { input_tokens?: number; output_tokens?: number } } | null;
  const usage = data?.usage;
  if (!data || !Array.isArray(data.content) || typeof usage?.input_tokens !== "number" || typeof usage.output_tokens !== "number") {
    throw new LlmError("bad_response", 502);
  }
  const costUsd = costOf("anthropic", model, usage.input_tokens, usage.output_tokens);
  if (data.stop_reason === "refusal") throw new LlmError("refusal", 200, costUsd);
  return { content: data.content, costUsd, inputTokens: usage.input_tokens, outputTokens: usage.output_tokens, ...cut(data.stop_reason === "max_tokens") };
}

const textOf = (content: AnthropicBlock[]) =>
  content
    .filter((b) => b.type === "text")
    .map((b) => b.text ?? "")
    .join("");

async function callAnthropic(apiKey: string, req: LlmRequest): Promise<LlmResult> {
  const { content, ...usage } = await postAnthropic(apiKey, req.model, {
    max_tokens: req.maxTokens,
    ...(req.system ? { system: req.system } : {}),
    messages: [{ role: "user", content: req.prompt }],
  });
  return { text: textOf(content), ...usage };
}

// Gemini API generateContent (M20). The key goes in a header only: a URL can end up in logs and error messages.
type GeminiPart = { text?: string; thought?: boolean; functionCall?: { id?: string; name?: string; args?: unknown }; thoughtSignature?: string };
// Finish reasons that mean the model declined, as Anthropic's "refusal" stop reason.
const GEMINI_REFUSALS = new Set(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII"]);

async function postGemini(apiKey: string, model: string, body: Record<string, unknown>): Promise<{ parts: GeminiPart[] } & Usage> {
  const data = (await post(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    { "x-goog-api-key": apiKey },
    body,
  )) as {
    candidates?: { content?: { parts?: GeminiPart[] }; finishReason?: string }[];
    promptFeedback?: { blockReason?: string };
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  } | null;
  const usage = data?.usageMetadata;
  if (typeof usage?.promptTokenCount !== "number") throw new LlmError("bad_response", 502);
  // Thinking tokens are billed as output (same as the local client, client/…/providers.py).
  const outputTokens = (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0);
  const costUsd = costOf("google", model, usage.promptTokenCount, outputTokens);
  const candidate = data!.candidates?.[0];
  if (data!.promptFeedback?.blockReason || GEMINI_REFUSALS.has(candidate?.finishReason ?? "")) throw new LlmError("refusal", 200, costUsd);
  if (!candidate) throw new LlmError("bad_response", 502);
  const parts = Array.isArray(candidate.content?.parts) ? candidate.content.parts : [];
  return { parts, costUsd, inputTokens: usage.promptTokenCount, outputTokens, ...cut(candidate.finishReason === "MAX_TOKENS") };
}

const geminiText = (parts: GeminiPart[]) =>
  parts
    .filter((p) => typeof p.text === "string" && !p.thought)
    .map((p) => p.text)
    .join("");

const geminiRequest = (req: { system?: string; maxTokens: number }) => ({
  ...(req.system ? { systemInstruction: { parts: [{ text: req.system }] } } : {}),
  // Low thinking, pinned like Anthropic's effort and OpenAI's reasoning_effort (each model's default differs).
  generationConfig: { maxOutputTokens: req.maxTokens, thinkingConfig: { thinkingLevel: "low" } },
});

async function callGemini(apiKey: string, req: LlmRequest): Promise<LlmResult> {
  const { parts, ...usage } = await postGemini(apiKey, req.model, {
    ...geminiRequest(req),
    contents: [{ role: "user", parts: [{ text: req.prompt }] }],
  });
  return { text: geminiText(parts), ...usage };
}

type ChatProvider = Exclude<Provider, "anthropic" | "google">;

const CHAT_URLS: Record<ChatProvider, string> = {
  openai: "https://api.openai.com/v1/chat/completions",
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
  nvidia: "https://integrate.api.nvidia.com/v1/chat/completions",
};

// OpenAI Chat Completions shape, also served by OpenRouter and NVIDIA.
// CR-8 follow-up: the lowest documented reasoning level of each open-weight reference ref, the counterpart of
// Anthropic's effort, OpenAI's reasoning_effort and Gemini's thinkingLevel (lesson M20); reasoning tokens count against
// max_tokens, so without it a thinking model can spend the whole cap before answering. Sources (checked 2026-12-23):
// - nvidia Qwen4: build.nvidia.com/qwen/qwen4-35b-a3b/apireference.md, chat_template_kwargs.enable_thinking (default true)
// - nvidia GLM-5.3 Flash: docs.api.nvidia.com/nim/reference/z-ai-glm-5-3-flash, reasoning_effort low|high|max (default
//   max); no documented way to turn thinking off
// - openrouter: openrouter.ai/docs/use-cases/reasoning-tokens, reasoning.effort; "none" is not confirmed for these ids
// Mirrored in client/src/pluganything_client/providers.py.
export const OPEN_REASONING: Record<string, Record<string, unknown>> = {
  "nvidia:qwen/qwen4-35b-a3b": { chat_template_kwargs: { enable_thinking: false } },
  "nvidia:z-ai/glm-5.3-flash": { reasoning_effort: "low" },
  "openrouter:qwen/qwen4-35b-a3b": { reasoning: { effort: "low" } },
  "openrouter:z-ai/glm-5.3-flash": { reasoning: { effort: "low" } },
};

type ChatMessage = {
  content?: string | null;
  refusal?: string | null;
  tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[];
};

async function postChat(
  provider: ChatProvider,
  apiKey: string,
  model: string,
  maxTokens: number,
  body: Record<string, unknown>,
): Promise<{ message: ChatMessage } & Usage> {
  const data = (await post(CHAT_URLS[provider], { authorization: `Bearer ${apiKey}` }, {
    model,
    // Reasoning tokens count against this limit, so the cost estimate's max output still holds.
    ...(provider === "openai" ? { max_completion_tokens: maxTokens, reasoning_effort: "low" } : { max_tokens: maxTokens }),
    ...(OPEN_REASONING[`${provider}:${model}`] ?? {}),
    ...body,
  })) as { choices?: { message?: ChatMessage; finish_reason?: string }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } } | null;
  const usage = data?.usage;
  const message = data?.choices?.[0]?.message;
  if (!message || typeof usage?.prompt_tokens !== "number" || typeof usage.completion_tokens !== "number") {
    throw new LlmError("bad_response", 502);
  }
  const costUsd = costOf(provider, model, usage.prompt_tokens, usage.completion_tokens);
  if (message.refusal) throw new LlmError("refusal", 200, costUsd);
  return { message, costUsd, inputTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens, ...cut(data!.choices![0]!.finish_reason === "length") };
}

async function callChatCompletions(provider: ChatProvider, apiKey: string, req: LlmRequest): Promise<LlmResult> {
  const { message, ...usage } = await postChat(provider, apiKey, req.model, req.maxTokens, {
    messages: [...(req.system ? [{ role: "system", content: req.system }] : []), { role: "user", content: req.prompt }],
  });
  return { text: message.content ?? "", ...usage };
}

// CR-5 behaviour tests: one assistant turn of a tool-use loop. The transcript is provider-neutral.
export type ToolDef = { name: string; description: string; schema: object };
// signature: Gemini's opaque thoughtSignature on a function call, sent back with it on the next turn (M20).
export type ToolCall = { id: string; name: string; input: unknown; signature?: string };
export type Turn =
  | { role: "user"; text: string }
  | { role: "assistant"; text: string; calls: ToolCall[] }
  | { role: "tool"; results: { id: string; content: string }[] };
export type ToolRequest = { model: string; system?: string; turns: Turn[]; tools: readonly ToolDef[]; maxTokens: number };
export type ToolResult = { text: string; calls: ToolCall[] } & Usage;

export async function callLlmTools(cred: Credential, req: ToolRequest): Promise<ToolResult> {
  price(cred.provider, req.model);
  if (cred.provider === "anthropic") {
    const { content, ...usage } = await postAnthropic(cred.apiKey, req.model, {
      max_tokens: req.maxTokens,
      ...(req.system ? { system: req.system } : {}),
      tools: req.tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.schema })),
      messages: req.turns.map((t) =>
        t.role === "user"
          ? { role: "user", content: t.text }
          : t.role === "assistant"
            ? {
                role: "assistant",
                content: [
                  ...(t.text ? [{ type: "text", text: t.text }] : []),
                  ...t.calls.map((c) => ({ type: "tool_use", id: c.id, name: c.name, input: c.input ?? {} })),
                ],
              }
            : { role: "user", content: t.results.map((r) => ({ type: "tool_result", tool_use_id: r.id, content: r.content })) },
      ),
    });
    const calls = content
      .filter((b) => b.type === "tool_use" && typeof b.id === "string" && typeof b.name === "string")
      .map((b) => ({ id: b.id!, name: b.name!, input: b.input ?? null }));
    return { text: textOf(content), calls, ...usage };
  }
  if (cred.provider === "google") return callGeminiTools(cred.apiKey, req);
  const { message, ...usage } = await postChat(cred.provider, cred.apiKey, req.model, req.maxTokens, {
    tools: req.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.schema } })),
    messages: [
      ...(req.system ? [{ role: "system", content: req.system }] : []),
      ...req.turns.flatMap((t): Record<string, unknown>[] =>
        t.role === "user"
          ? [{ role: "user", content: t.text }]
          : t.role === "assistant"
            ? [
                {
                  role: "assistant",
                  content: t.text || null,
                  tool_calls: t.calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) } })),
                },
              ]
            : t.results.map((r) => ({ role: "tool", tool_call_id: r.id, content: r.content })),
      ),
    ],
  });
  const calls = (message.tool_calls ?? [])
    .filter((c) => typeof c.id === "string" && typeof c.function?.name === "string")
    .map((c) => {
      let input: unknown = null;
      try {
        input = JSON.parse(c.function!.arguments ?? "{}");
      } catch {
        input = null;
      }
      return { id: c.id!, name: c.function!.name!, input };
    });
  return { text: message.content ?? "", calls, ...usage };
}

// Gemini has no call ids of its own on every model: calls get `call_<n>` per turn, results go back by name, in order.
async function callGeminiTools(apiKey: string, req: ToolRequest): Promise<ToolResult> {
  const { parts, ...usage } = await postGemini(apiKey, req.model, {
    ...geminiRequest(req),
    tools: [{ functionDeclarations: req.tools.map((t) => ({ name: t.name, description: t.description, parametersJsonSchema: t.schema })) }],
    contents: req.turns.map((t, i) => {
      if (t.role === "user") return { role: "user", parts: [{ text: t.text }] };
      if (t.role === "assistant") {
        return {
          role: "model",
          parts: [
            ...(t.text ? [{ text: t.text }] : []),
            ...t.calls.map((c) => ({ functionCall: { name: c.name, args: c.input ?? {} }, ...(c.signature ? { thoughtSignature: c.signature } : {}) })),
          ],
        };
      }
      const prev = req.turns[i - 1];
      const names = new Map(prev?.role === "assistant" ? prev.calls.map((c) => [c.id, c.name]) : []);
      return { role: "user", parts: t.results.map((r) => ({ functionResponse: { name: names.get(r.id) ?? r.id, response: { content: r.content } } })) };
    }),
  });
  const calls = parts
    .filter((p) => typeof p.functionCall?.name === "string")
    .map((p, n): ToolCall => ({
      id: `call_${n}`,
      name: p.functionCall!.name!,
      input: p.functionCall!.args ?? {},
      ...(typeof p.thoughtSignature === "string" ? { signature: p.thoughtSignature } : {}),
    }));
  return { text: geminiText(parts), calls, ...usage };
}

// One cheap authenticated call per provider, so a bad key fails when saved, not at test time.
// NVIDIA's GET /v1/models answers 200 to any key or none (checked 2026-12-21), so its check is a 1-token completion
// on the model being saved, or the first priced NVIDIA model (owner decision, M20; PR #63 review).
const KEY_CHECKS: Record<ByokProvider, (key: string, model?: string) => [string, RequestInit]> = {
  anthropic: (key) => ["https://api.anthropic.com/v1/models", { headers: { "x-api-key": key, "anthropic-version": "2026-10-21" } }],
  openai: (key) => ["https://api.openai.com/v1/models", { headers: { authorization: `Bearer ${key}` } }],
  openrouter: (key) => ["https://openrouter.ai/api/v1/key", { headers: { authorization: `Bearer ${key}` } }],
  google: (key) => ["https://generativelanguage.googleapis.com/v1beta/models", { headers: { "x-goog-api-key": key } }],
  nvidia: (key, model) => [
    CHAT_URLS.nvidia,
    {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: model ?? supportedModels("nvidia")[0], max_tokens: 1, messages: [{ role: "user", content: "hi" }] }),
    },
  ],
};

// accepted; rejected = the key is bad (401/403, or Google's 400 API_KEY_INVALID); unusable = Google refused for another
// reason (e.g. an unsupported location); model_unavailable = 404; payment_required = 402; bad_request = any other 4xx.
// 429, 5xx and network failures are LlmErrors (temporary). The provider's body is never returned.
export type KeyCheck = "accepted" | "rejected" | "unusable" | "model_unavailable" | "payment_required" | "bad_request";

// Reads only Google's error reason codes from the body.
async function googleKeyInvalid(res: Response): Promise<boolean> {
  try {
    const body = (await res.json()) as { error?: { details?: unknown } };
    const details = body?.error?.details;
    return Array.isArray(details) && details.some((d) => (d as { reason?: unknown } | null)?.reason === "API_KEY_INVALID");
  } catch {
    return false;
  }
}

export async function checkKey(cred: { provider: ByokProvider; apiKey: string; model?: string }): Promise<KeyCheck> {
  const [url, init] = KEY_CHECKS[cred.provider](cred.apiKey, cred.model);
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new LlmError("provider_error", 503);
  }
  if (cred.provider === "google" && res.status === 400) return (await googleKeyInvalid(res)) ? "rejected" : "unusable";
  await res.body?.cancel();
  if (res.ok) return "accepted";
  if (res.status === 401 || res.status === 403) return "rejected";
  if (res.status === 402) return "payment_required";
  if (res.status === 404) return "model_unavailable";
  if (res.status >= 400 && res.status < 500 && res.status !== 429) return "bad_request";
  throw new LlmError(res.status === 429 ? "rate_limited" : "provider_error", res.status);
}

export function supportedModels(provider: Provider): string[] {
  return Object.keys(PRICES[provider]);
}
