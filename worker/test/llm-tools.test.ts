import { afterEach, describe, expect, it, vi } from "vitest";
import { callLlmTools, LlmError, type Turn } from "../src/lib/llm";

const tools = [{ name: "stop", description: "Stop.", schema: { type: "object", properties: {} } }];
const turns: Turn[] = [
  { role: "user", text: "Walk to the wall" },
  { role: "assistant", text: "Stopping.", calls: [{ id: "c1", name: "stop", input: {} }] },
  { role: "tool", results: [{ id: "c1", content: '{"stopped":true}' }] },
];

function spy(reply: unknown, status = 200) {
  const bodies: Record<string, unknown>[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    bodies.push(JSON.parse(String(init!.body)));
    return status === 200 ? Response.json(reply) : new Response("provider secret detail", { status });
  });
  return bodies;
}

afterEach(() => vi.restoreAllMocks());

describe("callLlmTools — Anthropic", () => {
  it("sends tools and the transcript as tool_use / tool_result blocks; returns calls and cost", async () => {
    const bodies = spy({
      content: [
        { type: "text", text: "ok" },
        { type: "tool_use", id: "c2", name: "stop", input: {} },
      ],
      stop_reason: "tool_use",
      usage: { input_tokens: 1000, output_tokens: 200 },
    });
    const res = await callLlmTools(
      { provider: "anthropic", apiKey: "k" },
      { model: "claude-haiku-5-5", system: "S", turns, tools, maxTokens: 500 },
    );
    expect(res).toEqual({ text: "ok", calls: [{ id: "c2", name: "stop", input: {} }], costUsd: (1000 * 0.1 + 200 * 0.5) / 1e6, inputTokens: 1000, outputTokens: 200 });
    const b = bodies[0]!;
    expect(b.system).toBe("S");
    expect(b.tools).toEqual([{ name: "stop", description: "Stop.", input_schema: { type: "object", properties: {} } }]);
    expect(b.messages).toEqual([
      { role: "user", content: "Walk to the wall" },
      { role: "assistant", content: [{ type: "text", text: "Stopping." }, { type: "tool_use", id: "c1", name: "stop", input: {} }] },
      { role: "user", content: [{ type: "tool_result", tool_use_id: "c1", content: '{"stopped":true}' }] },
    ]);
  });

  it("maps a provider error without its body", async () => {
    spy(null, 500);
    const err = await callLlmTools({ provider: "anthropic", apiKey: "k" }, { model: "claude-haiku-5-5", turns, tools, maxTokens: 500 }).catch(
      (e) => e,
    );
    expect(err).toBeInstanceOf(LlmError);
    expect(String(err.message)).not.toContain("secret");
  });
});

describe("callLlmTools — OpenAI-compatible", () => {
  it("sends function tools and tool messages; parses tool_calls arguments", async () => {
    const bodies = spy({
      choices: [{ message: { content: null, tool_calls: [{ id: "c2", type: "function", function: { name: "stop", arguments: "{}" } }] } }],
      usage: { prompt_tokens: 100, completion_tokens: 10 },
    });
    const res = await callLlmTools({ provider: "openai", apiKey: "k" }, { model: "gpt-5-mini", system: "S", turns, tools, maxTokens: 500 });
    expect(res.calls).toEqual([{ id: "c2", name: "stop", input: {} }]);
    expect(res.text).toBe("");
    const b = bodies[0]!;
    expect(b.tools).toEqual([{ type: "function", function: { name: "stop", description: "Stop.", parameters: { type: "object", properties: {} } } }]);
    expect(b.messages).toEqual([
      { role: "system", content: "S" },
      { role: "user", content: "Walk to the wall" },
      { role: "assistant", content: "Stopping.", tool_calls: [{ id: "c1", type: "function", function: { name: "stop", arguments: "{}" } }] },
      { role: "tool", tool_call_id: "c1", content: '{"stopped":true}' },
    ]);
  });

  it("invalid JSON arguments become a null input (the world answers with an error)", async () => {
    spy({
      choices: [{ message: { content: "", tool_calls: [{ id: "c2", type: "function", function: { name: "move", arguments: "{oops" } }] } }],
      usage: { prompt_tokens: 1, completion_tokens: 1 },
    });
    const res = await callLlmTools({ provider: "openrouter", apiKey: "k" }, { model: "anthropic/claude-haiku-5-5", turns, tools, maxTokens: 500 });
    expect(res.calls).toEqual([{ id: "c2", name: "move", input: null }]);
  });
});
