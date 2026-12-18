import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { handle } from "../src/lib/router";

describe("router", () => {
  it("GET /health returns 200 {ok:true}", async () => {
    const res = await exports.default.fetch("http://x/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("unknown path returns 404 not_found", async () => {
    const res = await exports.default.fetch("http://x/nope");
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe("not_found");
    expect(typeof body.error.message).toBe("string");
  });

  it("HEAD answers like GET, without a body", async () => {
    const res = await exports.default.fetch("http://x/health", { method: "HEAD" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(await res.text()).toBe("");
    const seen: string[] = [];
    const routes = [{ method: "GET", path: "/p", handler: (r: Request) => (seen.push(r.method), new Response("body")) }];
    const page = await handle(new Request("http://x/p", { method: "HEAD" }), {} as Env, routes);
    expect(seen).toEqual(["GET"]);
    expect(await page.text()).toBe("");
    const missing = await exports.default.fetch("http://x/nope", { method: "HEAD" });
    expect(missing.status).toBe(404);
    expect(await missing.text()).toBe("");
  });

  it("wrong method on a known path returns 404", async () => {
    const res = await exports.default.fetch("http://x/health", { method: "POST" });
    expect(res.status).toBe(404);
  });

  it("handler exception returns 500 internal without leaking details", async () => {
    const routes = [
      {
        method: "GET",
        path: "/boom",
        handler: () => {
          throw new Error("secret db detail");
        },
      },
    ];
    const res = await handle(new Request("http://x/boom"), {} as Env, routes);
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ error: { code: "internal", message: "Internal error" } });
    expect(text).not.toContain("secret");
    expect(text).not.toContain("at ");
  });

  describe("path params", () => {
    const echo = (_req: Request, _env: Env, params: Record<string, string>) => Response.json(params);
    const routes = [
      { method: "GET", path: "/skills/:id+", handler: echo },
      { method: "POST", path: "/s/:id+/mcp", handler: echo },
      { method: "GET", path: "/v0/servers/:name", handler: echo },
    ];
    const get = (url: string, method = "GET") => handle(new Request(url, { method }), {} as Env, routes);

    it(":id+ captures a multi-segment id", async () => {
      expect(await (await get("http://x/skills/martial-arts/kung-fu")).json()).toEqual({ id: "martial-arts/kung-fu" });
    });

    it(":id+ followed by a literal suffix", async () => {
      const res = await get("http://x/s/cooking/fry-an-egg/mcp", "POST");
      expect(await res.json()).toEqual({ id: "cooking/fry-an-egg" });
    });

    it(":name matches exactly one segment", async () => {
      expect(await (await get("http://x/v0/servers/abc")).json()).toEqual({ name: "abc" });
      expect((await get("http://x/v0/servers/a/b")).status).toBe(404);
    });

    it("params are URL-decoded", async () => {
      expect(await (await get("http://x/v0/servers/a%20b")).json()).toEqual({ name: "a b" });
    });

    it("an empty param does not match", async () => {
      expect((await get("http://x/skills/")).status).toBe(404);
      expect((await get("http://x/s//mcp", "POST")).status).toBe(404);
    });

    it("malformed encoding returns 400 invalid_request", async () => {
      const res = await get("http://x/v0/servers/%E0%A4%A");
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("invalid_request");
    });
  });
});
