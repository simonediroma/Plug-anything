// Provider calls via fetch, no SDKs. Project key: Anthropic (M7); contributor keys (BYOK, M8): any provider below.

export const PROVIDERS = ["anthropic", "openai", "openrouter"] as const;
export type Provider = (typeof PROVIDERS)[number];
export type Credential = { provider: Provider; apiKey: string };
type Price = { input: number; output: number };

// USD per million tokens (input, output), per provider. A model without a price cannot be tested: spend must be measurable.
const PRICES: Record<Provider, Record<string, Price>> = {
  anthropic: { "claude-haiku-5-5": { input: 0.1, output: 0.5 } },
  openai: { "gpt-5-mini": { input: 0.25, output: 2 } },
  openrouter: { "anthropic/claude-haiku-5-5": { input: 0.1, output: 0.5 } },
};

export function isProvider(v: unknown): v is Provider {
  return typeof v === "string" && (PROVIDERS as readonly string[]).includes(v);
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
export type LlmResult = { text: string; costUsd: number };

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

async function callAnthropic(apiKey: string, req: LlmRequest): Promise<LlmResult> {
  let res: Response;
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": apiKey, "anthropic-version": "2026-10-21" },
      body: JSON.stringify({
        model: req.model,
        max_tokens: req.maxTokens,
        // Low effort keeps measured tests cheap; thinking tokens are billed as output.
        output_config: { effort: "low" },
        ...(req.system ? { system: req.system } : {}),
        messages: [{ role: "user", content: req.prompt }],
      }),
    });
  } catch {
    throw new LlmError("provider_error", 503);
  }
  if (!res.ok) {
    await res.body?.cancel();
    throw new LlmError(res.status === 429 ? "rate_limited" : "provider_error", res.status);
  }
  const data = (await res.json().catch(() => null)) as {
    content?: { type: string; text?: string }[];
    stop_reason?: string;
    usage?: { input_tokens?: number; output_tokens?: number };
  } | null;
  const usage = data?.usage;
  if (!data || !Array.isArray(data.content) || typeof usage?.input_tokens !== "number" || typeof usage.output_tokens !== "number") {
    throw new LlmError("bad_response", 502);
  }
  const costUsd = costOf("anthropic", req.model, usage.input_tokens, usage.output_tokens);
  if (data.stop_reason === "refusal") throw new LlmError("refusal", 200, costUsd);
  const text = data.content
    .filter((b) => b.type === "text")
    .map((b) => b.text ?? "")
    .join("");
  return { text, costUsd };
}

const CHAT_URLS: Record<Exclude<Provider, "anthropic">, string> = {
  openai: "https://api.openai.com/v1/chat/completions",
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
};

// OpenAI Chat Completions shape, also served by OpenRouter.
async function callChatCompletions(provider: "openai" | "openrouter", apiKey: string, req: LlmRequest): Promise<LlmResult> {
  let res: Response;
  try {
    res = await fetch(CHAT_URLS[provider], {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: req.model,
        // Reasoning tokens count against this limit, so the cost estimate's max output still holds.
        ...(provider === "openai" ? { max_completion_tokens: req.maxTokens, reasoning_effort: "low" } : { max_tokens: req.maxTokens }),
        messages: [...(req.system ? [{ role: "system", content: req.system }] : []), { role: "user", content: req.prompt }],
      }),
    });
  } catch {
    throw new LlmError("provider_error", 503);
  }
  if (!res.ok) {
    await res.body?.cancel();
    throw new LlmError(res.status === 429 ? "rate_limited" : "provider_error", res.status);
  }
  const data = (await res.json().catch(() => null)) as {
    choices?: { message?: { content?: string | null; refusal?: string | null } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  } | null;
  const usage = data?.usage;
  const message = data?.choices?.[0]?.message;
  if (!message || typeof usage?.prompt_tokens !== "number" || typeof usage.completion_tokens !== "number") {
    throw new LlmError("bad_response", 502);
  }
  const costUsd = costOf(provider, req.model, usage.prompt_tokens, usage.completion_tokens);
  if (message.refusal) throw new LlmError("refusal", 200, costUsd);
  return { text: message.content ?? "", costUsd };
}

// One cheap authenticated call per provider, so a bad key fails when saved, not at test time.
const KEY_CHECKS: Record<Provider, (key: string) => [string, Record<string, string>]> = {
  anthropic: (key) => ["https://api.anthropic.com/v1/models", { "x-api-key": key, "anthropic-version": "2026-10-21" }],
  openai: (key) => ["https://api.openai.com/v1/models", { authorization: `Bearer ${key}` }],
  openrouter: (key) => ["https://openrouter.ai/api/v1/key", { authorization: `Bearer ${key}` }],
};

// true = accepted, false = rejected by the provider (401/403); anything else is an LlmError.
export async function checkKey(cred: Credential): Promise<boolean> {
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
