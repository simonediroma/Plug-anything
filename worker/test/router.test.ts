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
});
