import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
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
