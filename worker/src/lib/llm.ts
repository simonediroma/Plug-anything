// Provider calls via fetch, no SDKs. Only Anthropic for now (project key, M7); BYOK providers come with M8.

// USD per million tokens (input, output). A model without a price cannot be tested: spend must be measurable.
const PRICES: Record<string, { input: number; output: number }> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
};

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

export function price(model: string): { input: number; output: number } {
  const p = PRICES[model];
  if (!p) throw new LlmError("unknown_model", 0);
  return p;
}

export function costOf(model: string, inputTokens: number, outputTokens: number): number {
  const p = price(model);
  return (inputTokens * p.input + outputTokens * p.output) / 1_000_000;
}

export async function callLlm(apiKey: string, req: LlmRequest): Promise<LlmResult> {
  price(req.model);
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
  const costUsd = costOf(req.model, usage.input_tokens, usage.output_tokens);
  if (data.stop_reason === "refusal") throw new LlmError("refusal", 200, costUsd);
  const text = data.content
    .filter((b) => b.type === "text")
    .map((b) => b.text ?? "")
    .join("");
  return { text, costUsd };
}
