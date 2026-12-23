import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { callLog, classify, ipPrefix, logRequest, mcpCalls, resourceOf } from "../src/admin/log";

const req = (url: string, headers: Record<string, string> = {}, init: RequestInit = {}) => new Request(url, { headers, ...init });

describe("admin request log", () => {
  it("classifies known agents, monitors and browsers", () => {
    const u = new URL("https://p/skills/x");
    expect(classify(req(u.href, { "user-agent": "Mozilla/5.0 Claude-User/1.0" }), u)).toMatchObject({ kind: "agent", agent: "Claude-User", operator: "Anthropic" });
    expect(classify(req(u.href, { "user-agent": "mcpbeat/2 (uptime)" }), u)).toMatchObject({ kind: "monitor", agent: "mcpbeat" });
    expect(classify(req(u.href, { "user-agent": "Mozilla/5.0 (X11) Firefox/140" }), u)).toMatchObject({ kind: "human" });
    expect(classify(req(u.href, { "user-agent": "Mozilla/5.0", accept: "text/markdown" }), u)).toMatchObject({ kind: "agent", agent: "unknown-agent" });
  });

  it("keeps only the referrer host or a safe ?src=", () => {
    const u = new URL("https://p/?src=mcp-registry");
    expect(classify(req(u.href), u).src).toBe("mcp-registry");
    const v = new URL("https://p/");
    expect(classify(req(v.href, { referer: "https://news.example.com/a?b=c" }), v).src).toBe("ref:news.example.com");
  });

  it("maps paths to resources; admin and health are not logged", () => {
    const r = (p: string, accept = "") => resourceOf(req(`https://p${p}`, { accept }), new URL(`https://p${p}`));
    expect(r("/mcp")).toEqual(["mcp", ""]);
    expect(r("/s/cooking/fry-an-egg/mcp")).toEqual(["mcp", "cooking/fry-an-egg"]);
    expect(r("/skills/cooking/fry-an-egg")).toEqual(["instruction", "cooking/fry-an-egg"]);
    expect(r("/skills/cooking/fry-an-egg.md")).toEqual(["instruction", "cooking/fry-an-egg"]);
    expect(r("/.well-known/agent-skills/fry-an-egg/SKILL.md")).toEqual(["instruction", "fry-an-egg"]);
    expect(r("/.well-known/agent-skills/index.json")).toEqual(["catalog", "agent-skills/index.json"]);
    expect(r("/v0.1/servers")).toEqual(["catalog", "/v0.1/servers"]);
    expect(r("/llms.txt")).toEqual(["llms", "llms.txt"]);
    expect(r("/docs/connect.md")).toEqual(["markdown", ""]);
    expect(r("/?q=egg")).toEqual(["search", ""]); // query text is never logged
    expect(r("/")).toEqual(["page", ""]);
    expect(r("/admin/stats")).toEqual([null, ""]);
    expect(r("/health")).toEqual([null, ""]);
  });

  const post = (body: unknown) => req("https://p/mcp", {}, { method: "POST", body: JSON.stringify(body) });
  // The hub answers stateless requests over SSE, one `data:` line per response.
  const sse = (...responses: unknown[]) => responses.map((r) => `event: message\ndata: ${JSON.stringify(r)}\n\n`).join("");

  it("reads MCP methods, tool and skill targets and clientInfo; each call carries its own outcome", async () => {
    const body = [
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { clientInfo: { name: "claude-ai", version: "0.1.0" } } },
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "fetch", arguments: { id: "cooking/fry-an-egg" } } },
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "search", arguments: { query: "private words" } } },
      { jsonrpc: "2.0", id: 4, method: "skills/get", params: { uri: "skill://cooking/fry-an-egg/SKILL.md" } },
      { jsonrpc: "2.0", id: 5, method: "resources/read", params: { uri: "skill://cooking/fry-an-egg/references/a.md" } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
    ];
    const parsed = await mcpCalls(post(body));
    expect(parsed.client).toBe("claude-ai/0.1.0");
    const res = sse(
      { jsonrpc: "2.0", id: 1, result: {} },
      { jsonrpc: "2.0", id: 2, result: { content: [] } },
      { jsonrpc: "2.0", id: 3, result: { content: [] } },
      { jsonrpc: "2.0", id: 4, error: { code: -32602, message: "no" } },
      { jsonrpc: "2.0", id: 5, result: { contents: [] } },
    );
    expect(callLog(parsed.calls, res)).toBe(
      "initialize#ok tools/call:fetch:cooking/fry-an-egg#ok tools/call:search#ok skills/get:cooking/fry-an-egg#err resources/read:cooking/fry-an-egg/references/a.md#ok notifications/initialized#none",
    );
  });

  it("M18: logs the declared model, parsed, on search; never the query; an invalid model is not logged", async () => {
    const body = [
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search", arguments: { query: "private words", "io.pluganything/model": "Anthropic:Claude-Haiku-5.5" } } },
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "search", arguments: { query: "x", "io.pluganything/model": "<script>" } } },
    ];
    const res = sse({ jsonrpc: "2.0", id: 1, result: {} }, { jsonrpc: "2.0", id: 2, error: { code: -32602, message: "bad" } });
    const line = callLog((await mcpCalls(post(body))).calls, res);
    expect(line).toBe("tools/call:search:model=anthropic/claude-haiku-5-5#ok tools/call:search#err");
    expect(line).not.toContain("private");
  });

  it("PR #68 review: a forged or failed load never reads as a load", async () => {
    const body = [
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "fetch", arguments: { id: "x skills/get:cooking/fry-an-egg" } } },
      { jsonrpc: "2.0", id: 2, method: "resources/read", params: { uri: "skill://a/b#ok c" } },
      { jsonrpc: "2.0", id: 3, method: "skills/get x#ok", params: {} },
      { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "fetch", arguments: { id: "nope/missing" } } },
    ];
    const res = sse(
      { jsonrpc: "2.0", id: 1, error: { code: -32602, message: "Unknown" } },
      { jsonrpc: "2.0", id: 2, error: { code: -32602, message: "Unknown" } },
      { jsonrpc: "2.0", id: 3, error: { code: -32601, message: "Unknown" } },
      { jsonrpc: "2.0", id: 4, error: { code: -32602, message: "Unknown" } },
    );
    const line = callLog((await mcpCalls(post(body))).calls, res);
    expect(line).toBe("tools/call:fetch:invalid#err resources/read:invalid#err invalid#err tools/call:fetch:nope/missing#err");
    // No response for a call (a 401/429 before MCP, a duplicate id) is a failure, never a success.
    expect(callLog((await mcpCalls(post(body.slice(3)))).calls, JSON.stringify({ error: { code: "rate_limited", message: "x" } }))).toBe(
      "tools/call:fetch:nope/missing#err",
    );
    const dup = [body[3], { ...body[3], params: { name: "fetch", arguments: { id: "cooking/fry-an-egg" } } }];
    expect(callLog((await mcpCalls(post(dup))).calls, sse({ jsonrpc: "2.0", id: 4, result: {} }))).toBe(
      "tools/call:fetch:nope/missing#err tools/call:fetch:cooking/fry-an-egg#err",
    );
  });

  it("keeps whole calls within 200 characters and counts the ones it drops", async () => {
    const body = Array.from({ length: 12 }, (_, i) => ({ jsonrpc: "2.0", id: i, method: "skills/get", params: { uri: `skill://cooking/fry-an-egg-${i}/SKILL.md` } }));
    const line = callLog((await mcpCalls(post(body))).calls, "");
    expect(line.length).toBeLessThanOrEqual(200);
    expect(line).toMatch(/ \+\d+$/);
    for (const call of line.split(" ").slice(0, -1)) expect(call).toMatch(/^skills\/get:cooking\/fry-an-egg-\d+#err$/);
  });

  it("reduces an IP to its /24 (IPv4) or /48 (IPv6) prefix, never more", () => {
    expect(ipPrefix("203.0.113.77")).toBe("203.0.113.0/24");
    expect(ipPrefix("2001:db8:abcd:12::1")).toBe("2001:db8:abcd::/48");
    expect(ipPrefix("2001:DB8::1")).toBe("2001:db8:0::/48");
    expect(ipPrefix("::ffff:198.51.100.9")).toBe("198.51.100.0/24");
    for (const bad of ["", "unknown", "300.1.1.1", "1.2.3", "2001:db8::g", "1::2::3"]) expect(ipPrefix(bad), bad).toBe("");
  });

  it("stop-criterion inputs: IP prefix, ASN, per-call outcome and the client name carried from initialize", async () => {
    const points: AnalyticsEngineDataPoint[] = [];
    const logEnv = Object.create(env, { AGENT_LOG: { value: { writeDataPoint: (p: AnalyticsEngineDataPoint) => points.push(p) } } }) as Env;
    const ua = "node-fetch/3 test-" + crypto.randomUUID();
    const mk = (body: unknown) =>
      new Request("https://p/mcp", {
        method: "POST",
        headers: { "user-agent": ua, "cf-connecting-ip": "198.51.100.23", "content-type": "application/json" },
        body: JSON.stringify(body),
        cf: { asn: 8075, country: "US" },
      } as RequestInit);
    const init = mk({ jsonrpc: "2.0", id: 1, method: "initialize", params: { clientInfo: { name: "acme-agent", version: "2" } } });
    await logRequest(logEnv, init, new Response(sse({ jsonrpc: "2.0", id: 1, result: {} })), 5, await mcpCalls(init));
    const later = mk({ jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "search", arguments: { query: "q" } } });
    await logRequest(logEnv, later, new Response(sse({ jsonrpc: "2.0", id: 7, result: {} })), 5, await mcpCalls(later));
    expect(points).toHaveLength(2);
    const [, p] = points;
    expect(p!.blobs![6]).toBe("tools/call:search#ok");
    expect(p!.blobs![12]).toBe("acme-agent/2"); // carried from initialize: (IP prefix, user agent), 24 h
    expect(p!.blobs![13]).toBe("198.51.100.0/24");
    expect(p!.doubles![5]).toBe(8075);
    expect(JSON.stringify(points)).not.toContain("198.51.100.23");
    vi.restoreAllMocks();
  });

  it("M18: an export download is logged with its skill and format", () => {
    const u = new URL("https://p/skills/cooking/fry-an-egg/export/cursor");
    expect(resourceOf(req(u.href), u)).toEqual(["instruction", "cooking/fry-an-egg/export/cursor"]);
  });

  it("never fails on a bad MCP body", async () => {
    expect(await mcpCalls(req("https://p/mcp", {}, { method: "POST", body: "{nope" }))).toEqual({ calls: [], client: "" });
  });
});
