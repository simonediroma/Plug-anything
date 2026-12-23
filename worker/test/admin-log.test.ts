import { describe, expect, it } from "vitest";
import { classify, mcpCalls, resourceOf } from "../src/admin/log";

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

  it("reads MCP methods, tool and skill targets and clientInfo from the body", async () => {
    const body = [
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { clientInfo: { name: "claude-ai", version: "0.1.0" } } },
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "fetch", arguments: { id: "cooking/fry-an-egg" } } },
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "search", arguments: { query: "private words" } } },
      { jsonrpc: "2.0", id: 4, method: "skills/get", params: { uri: "skill://cooking/fry-an-egg/SKILL.md" } },
      { jsonrpc: "2.0", id: 5, method: "resources/read", params: { uri: "skill://cooking/fry-an-egg/references/a.md" } },
    ];
    const r = req("https://p/mcp", {}, { method: "POST", body: JSON.stringify(body) });
    expect(await mcpCalls(r)).toEqual({
      calls: "initialize tools/call:fetch:cooking/fry-an-egg tools/call:search skills/get:cooking/fry-an-egg resources/read:cooking/fry-an-egg/references/a.md",
      client: "claude-ai/0.1.0",
    });
  });

  it("M18: logs the declared model, normalised, on search; never the query; an invalid model is not logged", async () => {
    const body = [
      { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search", arguments: { query: "private words", "io.pluganything/model": "Anthropic:Claude-Haiku-5.5" } } },
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "search", arguments: { query: "x", "io.pluganything/model": "<script>" } } },
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "fetch", arguments: { id: "cooking/fry-an-egg", "io.pluganything/format": "cursor" } } },
    ];
    const { calls } = await mcpCalls(req("https://p/mcp", {}, { method: "POST", body: JSON.stringify(body) }));
    expect(calls).toBe("tools/call:search:model=anthropic/claude-haiku-5-5 tools/call:search tools/call:fetch:cooking/fry-an-egg");
    expect(calls).not.toContain("private");
  });

  it("M18: an export download is logged with its skill and format", () => {
    const u = new URL("https://p/skills/cooking/fry-an-egg/export/cursor");
    expect(resourceOf(req(u.href), u)).toEqual(["instruction", "cooking/fry-an-egg/export/cursor"]);
  });

  it("never fails on a bad MCP body", async () => {
    expect(await mcpCalls(req("https://p/mcp", {}, { method: "POST", body: "{nope" }))).toEqual({ calls: "", client: "" });
  });
});
