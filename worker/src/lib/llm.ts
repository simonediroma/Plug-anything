// Provider calls via fetch, no SDKs. Project keys: every provider below (M7, M16, CR-8); contributor keys (BYOK, M8):
// BYOK_PROVIDERS only (nvidia joins in M20).

export const PROVIDERS = ["anthropic", "openai", "openrouter", "nvidia"] as const;
export type Provider = (typeof PROVIDERS)[number];
export const BYOK_PROVIDERS = ["anthropic", "openai", "openrouter"] as const satisfies readonly Provider[];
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
export type Usage = { costUsd: number; inputTokens: number; outputTokens: number };
export type LlmResult = { text: string } & Usage;

// Mapped provider failure: carries an HTTP status and a code, never the provider's body or our key.
export class LlmError extends Error {
  constructor(
    readonly code: "provider_error" | "rate_limited" | "refusal" | "bad_response" | "unknown_model",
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
  return cred.provider === "anthropic" ? callAnthropic(cred.apiKey, req) : callChatCompletions(cred.provider, cred.apiKey, req);
}

// Mapped HTTP failures: never the provider's body or our key.
async function post(url: string, headers: Record<string, string>, body: unknown): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  } catch {
    throw new LlmError("provider_error", 503);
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
  return { content: data.content, costUsd, inputTokens: usage.input_tokens, outputTokens: usage.output_tokens };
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

type ChatProvider = Exclude<Provider, "anthropic">;

const CHAT_URLS: Record<ChatProvider, string> = {
  openai: "https://api.openai.com/v1/chat/completions",
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
  nvidia: "https://integrate.api.nvidia.com/v1/chat/completions",
};

// OpenAI Chat Completions shape, also served by OpenRouter and NVIDIA.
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
    ...body,
  })) as { choices?: { message?: ChatMessage }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } } | null;
  const usage = data?.usage;
  const message = data?.choices?.[0]?.message;
  if (!message || typeof usage?.prompt_tokens !== "number" || typeof usage.completion_tokens !== "number") {
    throw new LlmError("bad_response", 502);
  }
  const costUsd = costOf(provider, model, usage.prompt_tokens, usage.completion_tokens);
  if (message.refusal) throw new LlmError("refusal", 200, costUsd);
  return { message, costUsd, inputTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens };
}

async function callChatCompletions(provider: ChatProvider, apiKey: string, req: LlmRequest): Promise<LlmResult> {
  const { message, ...usage } = await postChat(provider, apiKey, req.model, req.maxTokens, {
    messages: [...(req.system ? [{ role: "system", content: req.system }] : []), { role: "user", content: req.prompt }],
  });
  return { text: message.content ?? "", ...usage };
}

// CR-5 behaviour tests: one assistant turn of a tool-use loop. The transcript is provider-neutral.
export type ToolDef = { name: string; description: string; schema: object };
export type ToolCall = { id: string; name: string; input: unknown };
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

// One cheap authenticated call per provider, so a bad key fails when saved, not at test time.
const KEY_CHECKS: Record<ByokProvider, (key: string) => [string, Record<string, string>]> = {
  anthropic: (key) => ["https://api.anthropic.com/v1/models", { "x-api-key": key, "anthropic-version": "2026-10-21" }],
  openai: (key) => ["https://api.openai.com/v1/models", { authorization: `Bearer ${key}` }],
  openrouter: (key) => ["https://openrouter.ai/api/v1/key", { authorization: `Bearer ${key}` }],
};

// true = accepted, false = rejected by the provider (401/403); anything else is an LlmError.
export async function checkKey(cred: { provider: ByokProvider; apiKey: string }): Promise<boolean> {
  const [url, headers] = KEY_CHECKS[cred.provider](cred.apiKey);
  let res: Response;
  try {
    res = await fetch(url, { headers });
  } catch {
    throw new LlmError("provider_error", 503);
  }
  await res.body?.cancel();
  if (res.ok) return true;
  if (res.status === 401 || res.status === 403) return false;
  throw new LlmError(res.status === 429 ? "rate_limited" : "provider_error", res.status);
}

export function supportedModels(provider: Provider): string[] {
  return Object.keys(PRICES[provider]);
}
