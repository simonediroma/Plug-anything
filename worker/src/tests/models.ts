import { isProvider, supportsModel, type Provider } from "../lib/llm";

// CR-7 reference set: every skill version is measured on each of these models (wrangler.toml REFERENCE_MODELS,
// comma-separated `provider:model`). A score is stored under its ref, so the provider is part of the model's name.
export type ModelRef = { ref: string; provider: Provider; model: string };

// A model without a price in lib/llm.ts is rejected: its spend could not be measured against the cap.
export function parseModelRef(ref: string): ModelRef {
  const i = ref.indexOf(":");
  if (i <= 0 || i === ref.length - 1) throw new Error(`model must be provider:model (got ${JSON.stringify(ref)})`);
  const provider = ref.slice(0, i);
  const model = ref.slice(i + 1);
  if (!isProvider(provider)) throw new Error(`unknown provider ${JSON.stringify(provider)}`);
  if (!supportsModel(provider, model)) throw new Error(`no price for ${ref}`);
  return { ref, provider, model };
}

// Invalid entries are logged and left out; each run re-checks its own model before it starts.
export function referenceModels(env: Env): ModelRef[] {
  const out: ModelRef[] = [];
  for (const entry of String(env.REFERENCE_MODELS ?? "").split(",")) {
    const ref = entry.trim();
    if (!ref || out.some((m) => m.ref === ref)) continue;
    try {
      out.push(parseModelRef(ref));
    } catch (e) {
      console.error("REFERENCE_MODELS entry skipped", { error: (e as Error).message });
    }
  }
  return out;
}

// CR-8: REFERENCE_FALLBACKS (`ref=ref,…`) names, per reference model, the ref that runs when its provider refuses
// or has no project key (e.g. `nvidia:<model>=openrouter:<model>`). Both sides must be priced and name the same model
// (a fallback measures that model elsewhere, never another one); invalid pairs and duplicates are logged and left out.
export function referenceFallbacks(env: Env): Map<string, ModelRef> {
  const out = new Map<string, ModelRef>();
  for (const entry of String(env.REFERENCE_FALLBACKS ?? "").split(",")) {
    if (!entry.trim()) continue;
    try {
      const [from, to, ...rest] = entry.split("=").map((s) => s.trim());
      if (!from || !to || rest.length > 0) throw new Error("fallback must be ref=ref");
      const a = parseModelRef(from);
      const b = parseModelRef(to);
      if (a.model !== b.model) throw new Error(`fallback must be the same model: ${a.ref}=${b.ref}`);
      if (out.has(a.ref)) throw new Error(`duplicate fallback for ${a.ref}`);
      out.set(a.ref, b);
    } catch (e) {
      console.error("REFERENCE_FALLBACKS entry skipped", { error: (e as Error).message });
    }
  }
  return out;
}

// No google entry: commercial models are measured on the public hub only with a contributor's key (CR-8, M20).
const KEYS: Record<Exclude<Provider, "google">, "ANTHROPIC_API_KEY" | "OPENAI_API_KEY" | "OPENROUTER_API_KEY" | "NVIDIA_API_KEY"> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
  nvidia: "NVIDIA_API_KEY",
};

// One project key per provider; all but ANTHROPIC_API_KEY are optional secrets.
export function projectKey(env: Env, provider: Provider): string | null {
  if (provider === "google") return null;
  const key = (env as unknown as Record<string, unknown>)[KEYS[provider]];
  return typeof key === "string" && key !== "" ? key : null;
}
