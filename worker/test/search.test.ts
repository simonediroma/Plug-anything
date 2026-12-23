import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { modelKey } from "../src/catalog/scores";
import { ingestSkill } from "../src/catalog/store";
import { fakeAiAndVectorize, seedScore } from "./fakes";

type Content = { type: string; text: string };
type RpcResponse = { result?: { content: Content[]; isError?: boolean }; error?: { code: number; message: string } };

let fakes: ReturnType<typeof fakeAiAndVectorize>;
let ipCounter = 0;

function skillMd(name: string, description = `Do ${name}.`, license = "MIT"): string {
  return `---\nname: ${name}\ndescription: ${description}\nlicense: ${license}\n---\n\n# ${name}\n`;
}

async function addSkill(id: string, opts: { description?: string; embodied?: boolean; verified?: boolean; license?: string } = {}) {
  const name = id.split("/").pop()!;
  const files = [{ path: "SKILL.md", bytes: new TextEncoder().encode(skillMd(name, opts.description, opts.license)) }];
  if (opts.embodied) files.push({ path: "references/embodied.md", bytes: new TextEncoder().encode("arm") });
  await ingestSkill(env, { id, files }, { onBehalfOf: "simonediroma", sources: [] });
  if (opts.verified) await seedScore(id);
}

function matches(...pairs: [string, number][]) {
  fakes.query.mockResolvedValue({ matches: pairs.map(([id, score]) => ({ id, score })), count: pairs.length } as never);
}

function post(body: unknown, ip: string): Promise<Response> {
  return exports.default.fetch("http://x/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "cf-connecting-ip": ip },
    body: JSON.stringify(body),
  });
}

// Stateless 2025-era requests are answered over SSE: one `data:` line carries the JSON-RPC response.
async function rpcBody<T>(res: Response): Promise<T> {
  const text = await res.text();
  const data = text.split("\n").find((l) => l.startsWith("data: "));
  return JSON.parse(data ? data.slice("data: ".length) : text) as T;
}

async function call(name: string, args: unknown): Promise<RpcResponse> {
  const res = await post({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, `10.0.0.${++ipCounter}`);
  expect(res.status).toBe(200);
  return rpcBody<RpcResponse>(res);
}

async function search(args: unknown) {
  const { result } = await call("search", args);
  const [body, ...warnings] = result!.content;
  return { ...(JSON.parse(body!.text) as { results: { id: string; title: string; url: string; text: string }[] }), warnings, size: result!.content.reduce((n, c) => n + c.text.length, 0) };
}

beforeEach(async () => {
  await env.DB.batch([env.DB.prepare("DELETE FROM skill_scores"), env.DB.prepare("DELETE FROM test_runs"), env.DB.prepare("DELETE FROM skill_files"), env.DB.prepare("DELETE FROM skill_versions"), env.DB.prepare("DELETE FROM skills")]);
  fakes = fakeAiAndVectorize();
});

describe("ingest indexes the skill", () => {
  it("embeds name + description + SKILL.md and upserts with filter metadata", async () => {
    await addSkill("cooking/fry-an-egg", { embodied: true });
    const [, input] = fakes.embed.mock.calls[0]!;
    expect((input as { text: string[] }).text[0]).toContain("fry-an-egg");
    expect((input as { text: string[] }).text[0]).toContain("Do fry-an-egg.");
    expect(fakes.upsert).toHaveBeenCalledWith([
      { id: "cooking/fry-an-egg", values: [0.1, 0.2, 0.3], metadata: { status: "unverified", hasEmbodied: true, license: "MIT" } },
    ]);
  });

  it("re-ingesting identical content does not re-embed", async () => {
    await addSkill("cooking/fry-an-egg");
    await addSkill("cooking/fry-an-egg");
    expect(fakes.embed).toHaveBeenCalledTimes(1);
  });
});

describe("search", () => {
  it("returns id, title, url and a text with skill uri, server url, status, measured score", async () => {
    await addSkill("cooking/fry-an-egg", { verified: true });
    await addSkill("cooking/boil-an-egg");
    matches(["cooking/fry-an-egg", 0.9], ["cooking/boil-an-egg", 0.8]);
    const { results, warnings } = await search({ query: "egg" });
    expect(warnings).toEqual([]);
    expect(results.map((r) => r.id)).toEqual(["cooking/fry-an-egg", "cooking/boil-an-egg"]);
    const [fry, boil] = results;
    expect(fry).toMatchObject({ title: "fry-an-egg", url: "http://localhost:8787/skills/cooking/fry-an-egg" });
    expect(fry!.text).toContain("skill://cooking/fry-an-egg/SKILL.md");
    expect(fry!.text).toContain("http://localhost:8787/s/cooking/fry-an-egg/mcp");
    expect(fry!.text).toContain("status: verified");
    expect(fry!.text).toContain(
      "text score on anthropic:claude-haiku-5-5: 80 with / 40 without (3 tasks, generated from the skill; skill use 67%; tokens 3600 with / 3000 without)",
    );
    expect(boil!.text).toContain("status: unverified");
    expect(boil!.text).not.toContain("score");
  });

  it("CR-7: one line per model and kind; a behaviour score carries its declaration; no average", async () => {
    await addSkill("cooking/fry-an-egg", { verified: true, embodied: true });
    await seedScore("cooking/fry-an-egg", { model: "openai:gpt-5-mini", with: 60, without: 50, origin: "author", tasks: 1, skillUse: null, tokens: null });
    await seedScore("cooking/fry-an-egg", { kind: "behaviour", with: 90, without: 30, origin: "author" });
    matches(["cooking/fry-an-egg", 0.9]);
    const { results } = await search({ query: "egg" });
    const text = results[0]!.text;
    expect(text).toContain("text score on openai:gpt-5-mini: 60 with / 50 without (1 task, written by the author; skill use not measured; tokens not measured)");
    expect(text).toContain(
      "behaviour score on anthropic:claude-haiku-5-5: 90 with / 30 without (3 scenarios, written by the author; simulated tools — no physics, no robot; skill use 67%; tokens 3600 with / 3000 without)",
    );
    expect(text).not.toMatch(/\b70\b/);
    const { result } = await call("fetch", { id: "cooking/fry-an-egg" });
    const doc = JSON.parse((result as { content: { text: string }[] }).content[0]!.text);
    expect(doc.metadata.scores).toEqual([
      { model: "anthropic:claude-haiku-5-5", kind: "text", with: 80, without: 40, tasks: 3, taskOrigin: "generated-from-skill", skillUse: 0.67, tokensWith: 3600, tokensWithout: 3000 },
      { model: "openai:gpt-5-mini", kind: "text", with: 60, without: 50, tasks: 1, taskOrigin: "author", skillUse: null, tokensWith: null, tokensWithout: null },
      {
        model: "anthropic:claude-haiku-5-5",
        kind: "behaviour",
        with: 90,
        without: 30,
        tasks: 3,
        taskOrigin: "author",
        skillUse: 0.67,
        tokensWith: 3600,
        tokensWithout: 3000,
        note: "simulated tools — no physics, no robot",
      },
    ]);
  });

  it("CR-8: a free-tier score says so in search and in fetch metadata, through the one helper", async () => {
    await addSkill("cooking/fry-an-egg");
    await seedScore("cooking/fry-an-egg", { model: "nvidia:qwen/qwen4-35b-a3b" });
    matches(["cooking/fry-an-egg", 0.9]);
    const { results } = await search({ query: "egg" });
    expect(results[0]!.text).toContain("tokens 3600 with / 3000 without (free tier))");
    const { result } = await call("fetch", { id: "cooking/fry-an-egg" });
    const doc = JSON.parse((result as { content: { text: string }[] }).content[0]!.text);
    expect(doc.metadata.scores[0]).toMatchObject({ model: "nvidia:qwen/qwen4-35b-a3b", freeTier: true });
  });

  it("every verified result precedes every unverified one; similarity within a group", async () => {
    await addSkill("t/a");
    await addSkill("t/b", { verified: true });
    await addSkill("t/c", { verified: true });
    await addSkill("t/d");
    matches(["t/a", 0.95], ["t/d", 0.6], ["t/b", 0.5], ["t/c", 0.7]);
    const { results } = await search({ query: "x" });
    expect(results.map((r) => r.id)).toEqual(["t/c", "t/b", "t/a", "t/d"]);
  });

  it("agentType robot returns only embodied skills", async () => {
    await addSkill("t/arm", { embodied: true });
    await addSkill("t/chat");
    matches(["t/arm", 0.5], ["t/chat", 0.9]); // stale index metadata: D1 is re-checked
    const { results } = await search({ query: "x", context: { agentType: "robot" } });
    expect(results.map((r) => r.id)).toEqual(["t/arm"]);
    expect(fakes.query.mock.calls[0]![1]).toMatchObject({ filter: { hasEmbodied: true } });
  });

  it("license filter", async () => {
    await addSkill("t/mit");
    await addSkill("t/apache", { license: "Apache-2.0" });
    matches(["t/mit", 0.9], ["t/apache", 0.8]);
    const { results } = await search({ query: "x", context: { license: "Apache-2.0" } });
    expect(results.map((r) => r.id)).toEqual(["t/apache"]);
    expect(fakes.query.mock.calls[0]![1]).toMatchObject({ filter: { license: "Apache-2.0" } });
  });

  it("drops whole results to fit maxTokenBudget and warns", async () => {
    const ids = Array.from({ length: 10 }, (_, i) => `t/s${i}`);
    for (const id of ids) await addSkill(id, { description: "d".repeat(900) });
    matches(...ids.map((id, i): [string, number] => [id, 1 - i / 100]));
    const { results, warnings, size } = await search({ query: "x", maxTokenBudget: 600 });
    expect(results.length).toBeGreaterThan(0);
    expect(results.length).toBeLessThan(10);
    expect(results.map((r) => r.id)).toEqual(ids.slice(0, results.length));
    for (const r of results) expect(r.text).toContain("d".repeat(900));
    expect(size / 4).toBeLessThanOrEqual(600);
    expect(warnings[0]!.text).toMatch(/dropped/);
  });

  it("default budget is 2000 tokens", async () => {
    const ids = Array.from({ length: 15 }, (_, i) => `t/s${i}`);
    for (const id of ids) await addSkill(id, { description: "d".repeat(900) });
    matches(...ids.map((id): [string, number] => [id, 0.5]));
    const { results, size } = await search({ query: "x" });
    expect(results.length).toBeLessThan(15);
    expect(size / 4).toBeLessThanOrEqual(2000);
  });

  it("caps the query at 500 chars before embedding, with a warning", async () => {
    const { warnings } = await search({ query: "q".repeat(800) });
    const [, input] = fakes.embed.mock.calls[0]!;
    expect((input as { text: string[] }).text[0]!.length).toBe(500);
    expect(warnings[0]!.text).toMatch(/500/);
  });

  it("invalid arguments → JSON-RPC error", async () => {
    expect((await call("search", { query: 42 })).error?.code).toBe(-32602);
    expect((await call("search", { query: "x", context: { agentType: "alien" } })).error?.code).toBe(-32602);
  });
});

describe("fetch", () => {
  it("returns SKILL.md and metadata", async () => {
    await addSkill("cooking/fry-an-egg", { verified: true });
    const { result } = await call("fetch", { id: "cooking/fry-an-egg" });
    const doc = JSON.parse(result!.content[0]!.text) as { id: string; title: string; url: string; text: string; metadata: Record<string, unknown> };
    expect(doc.id).toBe("cooking/fry-an-egg");
    expect(doc.text).toBe(skillMd("fry-an-egg"));
    expect(doc.metadata).toEqual({
      license: "MIT",
      status: "verified",
      scores: [
        { model: "anthropic:claude-haiku-5-5", kind: "text", with: 80, without: 40, tasks: 3, taskOrigin: "generated-from-skill", skillUse: 0.67, tokensWith: 3600, tokensWithout: 3000 },
      ],
    });
  });

  it("unknown id → JSON-RPC error", async () => {
    const { error } = await call("fetch", { id: "nope/missing" });
    expect(error?.code).toBe(-32602);
  });
});

describe("M18: search by the caller's model", () => {
  const MODEL = "io.pluganything/model";

  it("normalises a caller's model and stored refs to one key", () => {
    expect(modelKey("anthropic:claude-haiku-5-5")).toBe("claude-haiku-5-5");
    expect(modelKey("openrouter:anthropic/claude-haiku-5-5")).toBe("claude-haiku-5-5");
    expect(modelKey("Claude-Haiku-5.5")).toBe("claude-haiku-5-5");
    expect(modelKey("claude-haiku-5-5-20261001")).toBe("claude-haiku-5-5");
    expect(modelKey("claude-haiku-5-5@20261001")).toBe("claude-haiku-5-5");
    expect(modelKey("gpt-5-mini-2026-08-07")).toBe("gpt-5-mini");
    expect(modelKey("qwen/qwen4-35b-a3b")).toBe("qwen4-35b-a3b");
    expect(modelKey("nvidia:qwen/qwen4-35b-a3b")).toBe("qwen4-35b-a3b");
    // Only known providers are a prefix: a tag after another colon stays part of the model.
    expect(modelKey("ollama:qwen4")).toBe("ollama:qwen4");
  });

  async function catalog() {
    await addSkill("t/a", { verified: true });
    await addSkill("t/b", { verified: true });
    await addSkill("t/c");
    await addSkill("t/d", { verified: true });
    await addSkill("t/e", { verified: true });
    // seedScore defaults to anthropic:claude-haiku-5-5 80/40; re-seed with explicit values.
    await env.DB.prepare("DELETE FROM skill_scores").run();
    await seedScore("t/a", { with: 60, without: 50 }); // gain 10 on haiku
    await seedScore("t/b", { model: "nvidia:qwen/qwen4-35b-a3b", with: 90, without: 10 }); // other model only
    await seedScore("t/d", { with: 50, without: 60 }); // loss on haiku
    await seedScore("t/e", { with: 90, without: 40 }); // gain 50 on haiku
    matches(["t/a", 0.9], ["t/b", 0.8], ["t/c", 0.99], ["t/d", 0.7], ["t/e", 0.6]);
  }

  it("with a model: measured gain on it first, by gain; then the rest in today's order; nothing hidden", async () => {
    await catalog();
    const plain = await search({ query: "x" });
    expect(plain.results.map((r) => r.id)).toEqual(["t/a", "t/b", "t/d", "t/e", "t/c"]);
    const { results } = await search({ query: "x", [MODEL]: "claude-haiku-5-5" });
    expect(results.map((r) => r.id)).toEqual(["t/e", "t/a", "t/b", "t/d", "t/c"]);
  });

  it("each result carries its score on that model first, labelled with model and task origin", async () => {
    await catalog();
    await seedScore("t/e", { model: "nvidia:qwen/qwen4-35b-a3b", with: 70, without: 60 });
    const { results } = await search({ query: "x", [MODEL]: "anthropic:claude-haiku-5-5" });
    const lines = results[0]!.text.split("\n").filter((l) => l.includes("score"));
    expect(lines[0]).toBe(
      "text score on anthropic:claude-haiku-5-5: 90 with / 40 without (3 tasks, generated from the skill; skill use 67%; tokens 3600 with / 3000 without)",
    );
    expect(lines[1]).toContain("text score on nvidia:qwen/qwen4-35b-a3b");
    const b = results.find((r) => r.id === "t/b")!;
    expect(b.text).toContain("no score measured on claude-haiku-5-5");
    expect(b.text).toContain("text score on nvidia:qwen/qwen4-35b-a3b");
  });

  it("the same model on two providers: both refs match, the smaller gain ranks", async () => {
    await addSkill("t/x", { verified: true });
    await addSkill("t/y", { verified: true });
    await env.DB.prepare("DELETE FROM skill_scores").run();
    await seedScore("t/x", { model: "nvidia:qwen/qwen4-35b-a3b", with: 90, without: 10 });
    await seedScore("t/x", { model: "openrouter:qwen/qwen4-35b-a3b", with: 50, without: 45 }); // min gain 5
    await seedScore("t/y", { model: "openrouter:qwen/qwen4-35b-a3b", with: 60, without: 40 }); // gain 20
    matches(["t/x", 0.9], ["t/y", 0.8]);
    const { results } = await search({ query: "x", [MODEL]: "qwen/qwen4-35b-a3b" });
    expect(results.map((r) => r.id)).toEqual(["t/y", "t/x"]);
    expect(results[1]!.text).toContain("text score on nvidia:qwen/qwen4-35b-a3b");
    expect(results[1]!.text).toContain("text score on openrouter:qwen/qwen4-35b-a3b");
  });

  it("a gain on a benchmark suite ranks before other gains; behaviour scores never rank", async () => {
    await addSkill("t/gen", { verified: true });
    await addSkill("t/suite", { verified: true });
    await addSkill("t/beh", { verified: true, embodied: true });
    await env.DB.prepare("DELETE FROM skill_scores").run();
    await seedScore("t/gen", { with: 95, without: 5 });
    await seedScore("t/suite", { with: 60, without: 50, origin: "suite:cooking@1" });
    await seedScore("t/beh", { kind: "behaviour", with: 99, without: 0 });
    matches(["t/gen", 0.9], ["t/suite", 0.8], ["t/beh", 0.95]);
    const { results } = await search({ query: "x", [MODEL]: "claude-haiku-5-5" });
    expect(results.map((r) => r.id)).toEqual(["t/suite", "t/gen", "t/beh"]);
  });

  it("an unknown model is accepted and simply has no scores", async () => {
    await catalog();
    const { results, warnings } = await search({ query: "x", [MODEL]: "gpt-9-ultra" });
    expect(warnings).toEqual([]);
    expect(results.map((r) => r.id)).toEqual(["t/a", "t/b", "t/d", "t/e", "t/c"]);
    for (const r of results) expect(r.text).toContain("no score measured on gpt-9-ultra");
  });

  it("without the argument, results are byte-identical to a search that never heard of it", async () => {
    await catalog();
    const a = await call("search", { query: "x" });
    const b = await call("search", { query: "x", context: {} });
    expect(JSON.stringify(a.result)).toBe(JSON.stringify(b.result));
    expect(a.result!.content[0]!.text).not.toContain("no score measured");
  });

  it("score lines count against the token budget; whole results drop from the tail with a warning", async () => {
    const ids = Array.from({ length: 10 }, (_, i) => `t/s${i}`);
    for (const id of ids) {
      await addSkill(id, { description: "d".repeat(700) });
      await seedScore(id, { with: 50 + i(id), without: 40 });
    }
    matches(...ids.map((id): [string, number] => [id, 0.5]));
    const { results, warnings, size } = await search({ query: "x", maxTokenBudget: 600, [MODEL]: "claude-haiku-5-5" });
    expect(results.length).toBeGreaterThan(0);
    expect(results.length).toBeLessThan(10);
    // Highest gain first: s9 has the largest.
    expect(results[0]!.id).toBe("t/s9");
    expect(size / 4).toBeLessThanOrEqual(600);
    expect(warnings.at(-1)!.text).toMatch(/dropped/);
    function i(id: string) {
      return Number(id.slice(3));
    }
  });

  it("invalid model values → JSON-RPC -32602", async () => {
    for (const v of [42, "", " ", "a".repeat(101), "claude haiku", "x\ny", "<script>", "anthropic:", "qwen/"]) {
      expect((await call("search", { query: "x", [MODEL]: v })).error?.code).toBe(-32602);
    }
  });

  it("declares the argument in the tool inputSchema", async () => {
    const res = await post({ jsonrpc: "2.0", id: 1, method: "tools/list" }, "10.1.0.9");
    const body = await rpcBody<{ result: { tools: { name: string; inputSchema: { properties: Record<string, unknown> } }[] } }>(res);
    const tools = Object.fromEntries(body.result.tools.map((t) => [t.name, t.inputSchema.properties]));
    expect(tools.search![MODEL]).toMatchObject({ type: "string" });
    expect(tools.fetch!["io.pluganything/format"]).toMatchObject({ type: "string", enum: ["cursor", "copilot", "agents-md", "system-prompt"] });
  });
});

describe("M18: fetch in a host export format", () => {
  const FORMAT = "io.pluganything/format";

  it("returns the M15 export text and its warnings instead of SKILL.md, and says which format it carries", async () => {
    const md = skillMd("fry-an-egg") + "\nSee [gone](references/gone.md).\n";
    await ingestSkill(env, { id: "cooking/fry-an-egg", files: [{ path: "SKILL.md", bytes: new TextEncoder().encode(md) }] }, { onBehalfOf: "o", sources: [] });
    const route = await exports.default.fetch("http://x/skills/cooking/fry-an-egg/export/cursor", { headers: { "cf-connecting-ip": "10.3.0.1" } });
    const { result } = await call("fetch", { id: "cooking/fry-an-egg", [FORMAT]: "cursor" });
    const doc = JSON.parse(result!.content[0]!.text) as { text: string; metadata: Record<string, unknown> };
    expect(doc.text).toBe(await route.text());
    expect(doc.metadata).toMatchObject({
      license: "MIT",
      status: "unverified",
      scores: [],
      format: "cursor",
      path: ".cursor/rules/fry-an-egg.mdc",
      exportWarnings: [{ code: "link_not_in_manifest", message: expect.any(String) }],
    });
  });

  it("without the format, fetch is unchanged (no format fields)", async () => {
    await addSkill("cooking/fry-an-egg");
    const { result } = await call("fetch", { id: "cooking/fry-an-egg" });
    const doc = JSON.parse(result!.content[0]!.text) as { text: string; metadata: Record<string, unknown> };
    expect(doc.text).toBe(skillMd("fry-an-egg"));
    expect(Object.keys(doc.metadata)).toEqual(["license", "status", "scores"]);
  });

  it("an unknown or non-string format → JSON-RPC -32602", async () => {
    await addSkill("cooking/fry-an-egg");
    for (const v of ["windsurf", 1, "", "CURSOR"]) expect((await call("fetch", { id: "cooking/fry-an-egg", [FORMAT]: v })).error?.code).toBe(-32602);
  });
});

describe("/mcp", () => {
  it("lists search and fetch", async () => {
    const res = await post({ jsonrpc: "2.0", id: 1, method: "tools/list" }, "10.1.0.1");
    const body = await rpcBody<{ result: { tools: { name: string }[] } }>(res);
    expect(body.result.tools.map((t) => t.name).sort()).toEqual(["fetch", "search"]);
  });

  it("rate-limits 60 requests per minute per IP → 429", async () => {
    // One fixed rate-limit window: requests straddling a minute boundary would reset the count.
    const now = vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
    onTestFinished(() => now.mockRestore());
    const list = { jsonrpc: "2.0", id: 1, method: "tools/list" };
    for (let i = 0; i < 60; i++) expect((await post(list, "10.2.0.1")).status).toBe(200);
    const res = await post(list, "10.2.0.1");
    expect(res.status).toBe(429);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("rate_limited");
    expect((await post(list, "10.2.0.2")).status).toBe(200);
  });
});
