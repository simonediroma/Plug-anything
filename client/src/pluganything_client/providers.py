"""The five providers, called over HTTPS with httpx and the user's own keys. No SDKs (as in the Worker's lib/llm.ts)."""

import os
import re
from dataclasses import dataclass
from typing import Mapping

import httpx

# Keys are read from these variables only: never from the command line, never printed or written.
KEY_ENV = {
    "anthropic": "ANTHROPIC_API_KEY",
    "openai": "OPENAI_API_KEY",
    "google": "GEMINI_API_KEY",
    "openrouter": "OPENROUTER_API_KEY",
    "nvidia": "NVIDIA_API_KEY",
}

CHAT_URLS = {
    "openai": "https://api.openai.com/v1/chat/completions",
    "openrouter": "https://openrouter.ai/api/v1/chat/completions",
    "nvidia": "https://integrate.api.nvidia.com/v1/chat/completions",
}
ANTHROPIC_URL = "https://api.anthropic.com/v1/messages"
GOOGLE_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
# Finish reasons that mean the model declined (lib/llm.ts GEMINI_REFUSALS).
GOOGLE_REFUSALS = {"SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII"}

# Model names as each provider writes them. Google's goes into the URL path, so it has no "/".
MODEL_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$")
GOOGLE_MODEL_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9.-]{0,127}$")
# An API key is one token of printable ASCII: anything else cannot go in an HTTP header.
KEY_RE = re.compile(r"^[\x21-\x7e]+$")


@dataclass
class Reply:
    text: str
    input_tokens: int
    output_tokens: int


class ProviderError(Exception):
    """A failed call: provider, code and HTTP status only, never the provider's body or the key."""

    def __init__(self, provider: str, code: str, status: int):
        super().__init__(f"{provider} call failed: {code} ({status})")
        self.status = status


class InvalidKey(Exception):
    """The key variable is set but cannot be a key. Names the variable, never the value."""

    def __init__(self, provider: str):
        super().__init__(f"{KEY_ENV[provider]} is not a valid key (invalid_key)")


def parse_ref(ref: str) -> tuple[str, str]:
    provider, sep, model = ref.partition(":")
    if not sep or provider not in KEY_ENV:
        raise ValueError(f"model must be provider:model with provider in {', '.join(KEY_ENV)}: {ref!r}")
    pattern = GOOGLE_MODEL_RE if provider == "google" else MODEL_RE
    if not pattern.fullmatch(model) or ".." in model:
        raise ValueError(f"invalid model name: {ref!r}")
    return provider, model


def key_for(provider: str, environ: Mapping[str, str] = os.environ) -> str | None:
    key = environ.get(KEY_ENV[provider]) or None
    if key is not None and not KEY_RE.fullmatch(key):
        raise InvalidKey(provider)
    return key


def post(client: httpx.Client, provider: str, url: str, headers: dict, body: dict) -> dict:
    try:
        res = client.post(url, headers=headers, json=body)
    except httpx.HTTPError:
        raise ProviderError(provider, "provider_error", 503) from None
    if res.status_code != 200:
        raise ProviderError(provider, "rate_limited" if res.status_code == 429 else "provider_error", res.status_code)
    try:
        return res.json()
    except ValueError:
        raise ProviderError(provider, "bad_response", 502) from None


# Same table as OPEN_REASONING in worker/src/lib/llm.ts: the lowest documented reasoning level of each open-weight
# reference ref (sources cited there and in docs/lessons.md).
OPEN_REASONING = {
    "nvidia:qwen/qwen4-35b-a3b": {"chat_template_kwargs": {"enable_thinking": False}},
    "nvidia:z-ai/glm-5.3-flash": {"reasoning_effort": "low"},
    "openrouter:qwen/qwen4-35b-a3b": {"reasoning": {"effort": "low"}},
    "openrouter:z-ai/glm-5.3-flash": {"reasoning": {"effort": "low"}},
}

# Same ceiling as MAX_OUTPUT_TOKENS in worker/src/tests/consumer.ts: every call, every provider (CR-8 follow-up).
MAX_OUTPUT_TOKENS = 2000


def call(client: httpx.Client, provider: str, model: str, key: str, *, system: str | None, prompt: str, max_tokens: int) -> Reply:
    max_tokens = min(max_tokens, MAX_OUTPUT_TOKENS)
    try:
        if provider == "anthropic":
            data = post(
                client,
                provider,
                ANTHROPIC_URL,
                {"x-api-key": key, "anthropic-version": "2026-10-21"},
                # Same request as the Worker (lib/llm.ts postAnthropic): low effort keeps tests cheap.
                {
                    "model": model,
                    "output_config": {"effort": "low"},
                    "max_tokens": max_tokens,
                    **({"system": system} if system else {}),
                    "messages": [{"role": "user", "content": prompt}],
                },
            )
            if data.get("stop_reason") == "refusal":
                raise ProviderError(provider, "refusal", 200)
            text = "".join(b.get("text", "") for b in data["content"] if b.get("type") == "text")
            return Reply(text, int(data["usage"]["input_tokens"]), int(data["usage"]["output_tokens"]))
        if provider == "google":
            data = post(
                client,
                provider,
                GOOGLE_URL.format(model=model),
                {"x-goog-api-key": key},
                {
                    **({"systemInstruction": {"parts": [{"text": system}]}} if system else {}),
                    "contents": [{"role": "user", "parts": [{"text": prompt}]}],
                    # Same as the Worker (lib/llm.ts geminiRequest): low thinking, pinned.
                    "generationConfig": {"maxOutputTokens": max_tokens, "thinkingConfig": {"thinkingLevel": "low"}},
                },
            )
            usage = data["usageMetadata"]
            int(usage["promptTokenCount"])  # a reply without it is a bad response, refusal or not (as the Worker)
            candidates = data.get("candidates") or []
            # Same as the Worker (lib/llm.ts postGemini): a blocked prompt or a safety stop is a refusal.
            if (data.get("promptFeedback") or {}).get("blockReason") or (candidates and candidates[0].get("finishReason") in GOOGLE_REFUSALS):
                raise ProviderError(provider, "refusal", 200)
            parts = candidates[0].get("content", {}).get("parts", [])
            # Thinking tokens are billed as output; thought parts are not the answer.
            out = int(usage.get("candidatesTokenCount", 0)) + int(usage.get("thoughtsTokenCount", 0))
            text = "".join(p.get("text", "") for p in parts if not p.get("thought"))
            return Reply(text, int(usage["promptTokenCount"]), out)
        # Same limits as the Worker (lib/llm.ts postChat): OpenAI reasoning models run at low effort.
        limit = {"max_completion_tokens": max_tokens, "reasoning_effort": "low"} if provider == "openai" else {"max_tokens": max_tokens}
        data = post(
            client,
            provider,
            CHAT_URLS[provider],
            {"authorization": f"Bearer {key}"},
            {"model": model, **limit, **OPEN_REASONING.get(f"{provider}:{model}", {}), "messages": [*([{"role": "system", "content": system}] if system else []), {"role": "user", "content": prompt}]},
        )
        message = data["choices"][0]["message"]
        if message.get("refusal"):
            raise ProviderError(provider, "refusal", 200)
        return Reply(message.get("content") or "", int(data["usage"]["prompt_tokens"]), int(data["usage"]["completion_tokens"]))
    except (KeyError, IndexError, TypeError, ValueError, AttributeError):
        raise ProviderError(provider, "bad_response", 502) from None
