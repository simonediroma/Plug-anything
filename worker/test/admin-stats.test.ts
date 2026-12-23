import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { skills } from "../src/admin/sources";
import { routes } from "../src/admin/routes";
import { handle } from "../src/lib/router";
import { fakeAiAndVectorize } from "./fakes";

const PASSWORD = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
const testEnv = { ...env, ADMIN_PASSWORD: PASSWORD, CF_ACCOUNT_ID: "acct", CF_ANALYTICS_TOKEN: "tok" } as Env;
const basic = (pw: string) => ({ authorization: "Basic " + btoa(`admin:${pw}`) });
const call = (path: string, headers: Record<string, string> = {}, e: Env = testEnv) =>
  handle(new Request("http://localhost:8787" + path, { headers: { "cf-connecting-ip": "203.0.113.9", ...headers } }), e, routes);

beforeEach(async () => {
  const { keys } = await env.CACHE.list({ prefix: "rl:" });
  await Promise.all(keys.map((k) => env.CACHE.delete(k.name)));
});
afterEach(() => vi.restoreAllMocks());

describe("admin stats auth", () => {
  it("is disabled without ADMIN_PASSWORD", async () => {
    const res = await call("/admin/stats", basic("x"), { ...env } as Env);
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ error: { code: "admin_disabled" } });
  });

  it("asks for Basic auth and refuses a wrong password", async () => {
    for (const h of [{}, basic("wrong")]) {
      const res = await call("/admin/stats", h);
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toMatch(/^Basic realm="admin"/);
      expect(await res.json()).toMatchObject({ error: { code: "unauthorized" } });
    }
  });

  it("locks an IP out after 10 failures in a minute, even with the right password", async () => {
    for (let i = 0; i < 10; i++) expect((await call("/admin/stats", basic("wrong"))).status).toBe(401);
    expect((await call("/admin/stats", basic(PASSWORD))).status).toBe(429);
  });

  it("tells what is missing when the Cloudflare secrets are not set", async () => {
    const res = await call("/admin/stats", basic(PASSWORD), { ...env, ADMIN_PASSWORD: PASSWORD } as Env);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.text()).toContain("Set the CF_ACCOUNT_ID and CF_ANALYTICS_TOKEN secrets");
  });
});

describe("admin stats agents tab", () => {
  it("renders Analytics Engine rows escaped, with the range in the query", async () => {
    const queries: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      expect(String(input)).toBe("https://api.cloudflare.com/client/v4/accounts/acct/analytics_engine/sql");
      queries.push(String(init?.body));
      return Response.json({ data: [{ day: "2026-12-02 00:00:00", kind: "agent", agent: "<script>x</script>", operator: "o", hits: 3 }] });
    });
    const res = await call("/admin/stats?tab=agents&from=2026-12-01&to=2026-12-10&gran=week", basic(PASSWORD));
    const body = await res.text();
    expect(res.status).toBe(200);
    expect(body).not.toContain('class="warn"');
    expect(body).toContain("&lt;script&gt;x&lt;/script&gt;");
    expect(body).not.toContain("<script>x");
    expect(queries[0]).toContain("toDateTime('2026-12-01 00:00:00')");
    expect(queries[0]).toContain("toDateTime('2026-12-11 00:00:00')");
    expect(queries[0]).toContain("blob1 = 'localhost:8787'");
  });

  it("ignores an invalid range and falls back to the last 28 days", async () => {
    const queries: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_i, init) => {
      queries.push(String(init?.body));
      return Response.json({ data: [] });
    });
    await call("/admin/stats?from=2026-12-01'--&to=x", basic(PASSWORD));
    expect(queries[0]).not.toContain("'--");
  });
});

describe("request log", () => {
  it("logs a hub MCP call without its search text", async () => {
    fakeAiAndVectorize();
    const points: AnalyticsEngineDataPoint[] = [];
    vi.spyOn(env.AGENT_LOG, "writeDataPoint").mockImplementation((p) => void points.push(p!));
    const body = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search", arguments: { query: "secret words" } } };
    await exports.default.fetch("http://localhost:8787/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "user-agent": "Claude-User" },
      body: JSON.stringify(body),
    });
    await vi.waitFor(() => expect(points).toHaveLength(1));
    expect(points[0]!.blobs!.slice(1, 8)).toEqual(["agent", "Claude-User", "Anthropic", "mcp", "/mcp", "tools/call:search#ok", "POST"]);
    expect(JSON.stringify(points)).not.toContain("secret words");
  });
});

describe("skills requested (M18 log format)", () => {
  it("counts only successful MCP loads; rows logged before M18 (no outcome) still count", () => {
    const rows = [
      { resource: "mcp", detail: "tools/call:fetch:cooking/fry-an-egg#ok skills/get:cooking/fry-an-egg#err tools/call:fetch:invalid#err", hits: 2 },
      { resource: "mcp", detail: "skills/get:cooking/fry-an-egg resources/read:cooking/fry-an-egg/references/a.md#ok", hits: 1 },
    ];
    expect(skills(rows)).toEqual([{ skill: "cooking/fry-an-egg", web: 0, mcp_fetch: 2, mcp_skill: 1, mcp_resource: 1, hits: 4 }]);
  });
});
