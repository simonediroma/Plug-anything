import json

import httpx
import pytest

from pluganything_client.providers import KEY_ENV, InvalidKey, ProviderError, call, key_for, parse_ref

KEY = "sk-test-secret-123"


def recorder(reply: dict, status: int = 200):
    seen: list[httpx.Request] = []

    def handle(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(status, json=reply)

    return httpx.Client(transport=httpx.MockTransport(handle)), seen


CHAT_REPLY = {"choices": [{"message": {"content": "hi"}}], "usage": {"prompt_tokens": 11, "completion_tokens": 7}}


def test_keys_come_from_the_documented_variables_only():
    assert KEY_ENV == {
        "anthropic": "ANTHROPIC_API_KEY",
        "openai": "OPENAI_API_KEY",
        "google": "GEMINI_API_KEY",
        "openrouter": "OPENROUTER_API_KEY",
        "nvidia": "NVIDIA_API_KEY",
    }
    assert key_for("google", {"GEMINI_API_KEY": KEY, "GOOGLE_API_KEY": "other"}) == KEY
    assert key_for("google", {"GOOGLE_API_KEY": "other"}) is None
    assert key_for("openai", {"OPENAI_API_KEY": ""}) is None


@pytest.mark.parametrize(
    "ref,expected",
    [
        ("anthropic:claude-haiku-5-5", ("anthropic", "claude-haiku-5-5")),
        ("nvidia:meta/llama-3.3-70b-instruct", ("nvidia", "meta/llama-3.3-70b-instruct")),
        ("openrouter:anthropic/claude-haiku-5-5", ("openrouter", "anthropic/claude-haiku-5-5")),
        ("google:gemini-2.5-flash", ("google", "gemini-2.5-flash")),
    ],
)
def test_parse_ref(ref, expected):
    assert parse_ref(ref) == expected


@pytest.mark.parametrize(
    "ref", ["claude-haiku-5-5", "mistral:x", "openai:", "google:models/../x", "google:a/b", "openai:a b", "nvidia:../x", "openai:gpt\n"]
)
def test_parse_ref_rejects_bad_refs(ref):
    with pytest.raises(ValueError):
        parse_ref(ref)


def test_anthropic():
    client, seen = recorder({"content": [{"type": "text", "text": "hi"}], "usage": {"input_tokens": 5, "output_tokens": 3}})
    out = call(client, "anthropic", "claude-haiku-5-5", KEY, system="sys", prompt="p", max_tokens=100)
    assert (out.text, out.input_tokens, out.output_tokens) == ("hi", 5, 3)
    req = seen[0]
    assert str(req.url) == "https://api.anthropic.com/v1/messages"
    assert req.headers["x-api-key"] == KEY
    body = json.loads(req.content)
    # Same request as the Worker's postAnthropic (worker/src/lib/llm.ts), low effort included.
    assert body == {
        "model": "claude-haiku-5-5",
        "output_config": {"effort": "low"},
        "max_tokens": 100,
        "system": "sys",
        "messages": [{"role": "user", "content": "p"}],
    }


@pytest.mark.parametrize(
    "provider,url",
    [
        ("openai", "https://api.openai.com/v1/chat/completions"),
        ("openrouter", "https://openrouter.ai/api/v1/chat/completions"),
        ("nvidia", "https://integrate.api.nvidia.com/v1/chat/completions"),
    ],
)
def test_chat_completions_providers(provider, url):
    client, seen = recorder(CHAT_REPLY)
    out = call(client, provider, "m", KEY, system=None, prompt="p", max_tokens=100)
    assert (out.text, out.input_tokens, out.output_tokens) == ("hi", 11, 7)
    req = seen[0]
    assert str(req.url) == url
    assert req.headers["authorization"] == f"Bearer {KEY}"
    body = json.loads(req.content)
    assert body["messages"] == [{"role": "user", "content": "p"}]
    # Same limits as the Worker's postChat: OpenAI reasoning models run at low effort.
    limits = {k: body[k] for k in ("max_tokens", "max_completion_tokens", "reasoning_effort") if k in body}
    expected = {"max_completion_tokens": 100, "reasoning_effort": "low"} if provider == "openai" else {"max_tokens": 100}
    assert limits == expected


def test_google_sends_the_key_in_a_header_never_in_the_url():
    client, seen = recorder(
        {
            "candidates": [{"content": {"parts": [{"text": "h"}, {"text": "i"}]}}],
            "usageMetadata": {"promptTokenCount": 4, "candidatesTokenCount": 2, "thoughtsTokenCount": 1},
        }
    )
    out = call(client, "google", "gemini-2.5-flash", KEY, system="sys", prompt="p", max_tokens=100)
    assert (out.text, out.input_tokens, out.output_tokens) == ("hi", 4, 3)
    req = seen[0]
    assert str(req.url) == "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent"
    assert KEY not in str(req.url)
    assert req.headers["x-goog-api-key"] == KEY
    body = json.loads(req.content)
    assert body["systemInstruction"] == {"parts": [{"text": "sys"}]}
    assert body["contents"] == [{"role": "user", "parts": [{"text": "p"}]}]
    # Pinned low thinking, as the Worker (lib/llm.ts geminiRequest).
    assert body["generationConfig"] == {"maxOutputTokens": 100, "thinkingConfig": {"thinkingLevel": "low"}}


def test_google_ignores_thought_parts():
    client, _ = recorder(
        {
            "candidates": [{"content": {"parts": [{"text": "plan…", "thought": True}, {"text": "hi"}]}, "finishReason": "STOP"}],
            "usageMetadata": {"promptTokenCount": 4, "candidatesTokenCount": 2},
        }
    )
    assert call(client, "google", "gemini-3.5-flash-lite", KEY, system=None, prompt="p", max_tokens=10).text == "hi"


@pytest.mark.parametrize(
    "reply",
    [
        {"promptFeedback": {"blockReason": "SAFETY"}, "usageMetadata": {"promptTokenCount": 4}},
        *(
            {"candidates": [{"finishReason": reason}], "usageMetadata": {"promptTokenCount": 4, "candidatesTokenCount": 0}}
            for reason in ["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII"]
        ),
    ],
)
def test_google_blocked_prompt_or_safety_stop_is_a_refusal(reply):
    # Same mapping as the Worker (lib/llm.ts postGemini): a refusal, not a bad response or empty text.
    client, _ = recorder(reply)
    with pytest.raises(ProviderError, match="refusal") as err:
        call(client, "google", "gemini-3.5-flash-lite", KEY, system=None, prompt="p", max_tokens=10)
    assert err.value.status == 200


def test_errors_carry_status_but_never_the_body_or_key():
    client, _ = recorder({"error": f"bad key {KEY}"}, status=401)
    with pytest.raises(ProviderError) as err:
        call(client, "openai", "m", KEY, system=None, prompt="p", max_tokens=10)
    assert err.value.status == 401
    assert KEY not in str(err.value) and "bad key" not in str(err.value)


def test_malformed_reply_is_a_bad_response():
    client, _ = recorder({"choices": []})
    with pytest.raises(ProviderError, match="bad_response"):
        call(client, "nvidia", "m", KEY, system=None, prompt="p", max_tokens=10)


def test_network_failure_is_a_provider_error():
    def boom(request):
        raise httpx.ConnectError("down", request=request)

    with pytest.raises(ProviderError, match="provider_error"):
        call(httpx.Client(transport=httpx.MockTransport(boom)), "anthropic", "m", KEY, system=None, prompt="p", max_tokens=10)


@pytest.mark.parametrize("bad", ["sk-abc\n", "sk-ab c", "sk-\u00e8", "sk-\x00"])
def test_an_invalid_key_is_reported_by_variable_never_by_value(bad):
    with pytest.raises(InvalidKey) as err:
        key_for("openai", {"OPENAI_API_KEY": bad})
    assert "OPENAI_API_KEY" in str(err.value) and "invalid_key" in str(err.value)
    assert bad.strip() not in str(err.value)


@pytest.mark.parametrize("provider,model", [("anthropic", "claude-haiku-5-5"), ("openai", "gpt-5-mini"), ("nvidia", "qwen/qwen4-35b-a3b")])
def test_output_tokens_are_capped_like_the_worker(provider, model):
    # Same ceiling as MAX_OUTPUT_TOKENS in worker/src/tests/consumer.ts: one value for every provider and call.
    from pluganything_client.providers import MAX_OUTPUT_TOKENS

    assert MAX_OUTPUT_TOKENS == 2000
    reply = {"content": [{"type": "text", "text": "hi"}], "usage": {"input_tokens": 5, "output_tokens": 3}} if provider == "anthropic" else CHAT_REPLY
    client, seen = recorder(reply)
    call(client, provider, model, KEY, system=None, prompt="p", max_tokens=4000)
    body = json.loads(seen[0].content)
    assert body.get("max_tokens", body.get("max_completion_tokens")) == MAX_OUTPUT_TOKENS


@pytest.mark.parametrize(
    "provider,model,extra",
    [
        ("nvidia", "qwen/qwen4-35b-a3b", {"chat_template_kwargs": {"enable_thinking": False}}),
        ("nvidia", "z-ai/glm-5.3-flash", {"reasoning_effort": "low"}),
        ("openrouter", "qwen/qwen4-35b-a3b", {"reasoning": {"effort": "low"}}),
        ("openrouter", "z-ai/glm-5.3-flash", {"reasoning": {"effort": "low"}}),
    ],
)
def test_open_weight_refs_send_the_same_reasoning_parameter_as_the_worker(provider, model, extra):
    # Same table as OPEN_REASONING in worker/src/lib/llm.ts.
    client, seen = recorder(CHAT_REPLY)
    call(client, provider, model, KEY, system=None, prompt="p", max_tokens=100)
    body = json.loads(seen[0].content)
    for k, v in extra.items():
        assert body[k] == v


def test_other_models_get_no_reasoning_parameter():
    client, seen = recorder(CHAT_REPLY)
    call(client, "openrouter", "anthropic/claude-haiku-5-5", KEY, system=None, prompt="p", max_tokens=100)
    assert sorted(json.loads(seen[0].content)) == ["max_tokens", "messages", "model"]
