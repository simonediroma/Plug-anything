import { describe, expect, it } from "vitest";
import { discover, parseSource, type Config } from "../external/discover";

const SHA = "a".repeat(40);
const TYPE = "application/agent-skills+md";
const config: Config = { limit: 10, perRepo: 1, minScore: 40, finders: [{ name: "F", url: "https://f.example/search" }, { name: "Down", url: "https://down.example/search" }], queries: ["q"], exclude: { "urn:air:x:excluded": "not marketing", "bad/repo": "whole repo" } };
const hit = (identifier: string, repo: string, score = 90, extra = {}) => ({ identifier: `urn:air:x:${identifier}`, type: TYPE, url: `https://github.com/${repo}/tree/${SHA}/skills/${identifier}`, score, ...extra });

const net = (results: unknown[]): typeof fetch =>
  (async (input: string | URL | Request) => {
    const url = String(input);
    if (url === "https://f.example/search") return Response.json({ results });
    if (url.startsWith("https://down.example")) return new Response("", { status: 500 });
    const m = /skills\/([\w-]+)\/(.+)$/.exec(url);
    if (m?.[2] === "SKILL.md" && m[1] !== "missing") return new Response(`---\nname: ${m[1] === "copy" ? "one" : m[1]}\ndescription: d\n---\nSee [r](references/r.md) and [gone](references/gone.md).\n`);
    if (m?.[2] === "references/r.md") return new Response("ref");
    return new Response("", { status: 404 });
  }) as typeof fetch;

describe("discover (M29)", () => {
  it("pins GitHub skills, and says why it skips the rest", async () => {
    const out = await discover(config, net([
      hit("one", "o/a", 95), hit("two", "o/a", 90), hit("copy", "o/b", 80), hit("excluded", "o/c"), hit("any", "bad/repo"), hit("missing", "o/d"), hit("low", "o/e", 10),
      hit("floating", "o/f", 90, { url: "https://raw.githubusercontent.com/o/f/main/SKILL.md" }), hit("server", "o/g", 90, { type: "application/mcp-server+json" }),
    ]));
    expect(out.skills.map((s) => s.id)).toEqual(["o/a/skills/one"]);
    expect(out.skills[0]!.files.map((f) => f.path)).toEqual(["SKILL.md", "references/r.md"]);
    const why = Object.fromEntries(out.skipped.map((s) => [s.identifier.split(":").pop(), s.reason]));
    expect(Object.keys(why).sort()).toEqual(["any", "copy", "excluded", "floating", "missing", "two"]);
    expect(why.copy).toContain("same content");
    expect(out.errors).toHaveLength(1);
  });

  it("the same content gives the same version", async () => {
    const [a, b] = await Promise.all([discover(config, net([hit("one", "o/a")])), discover(config, net([hit("one", "o/a")]))]);
    expect(a.skills[0]!.version).toBe(b.skills[0]!.version);
  });

  it("accepts only a folder at a full commit", () => {
    expect(parseSource(`https://github.com/o/r/tree/${SHA}/a%20b/c/`)).toEqual({ repo: "o/r", commit: SHA, dir: "a b/c" });
    for (const u of [`https://github.com/o/r/tree/main/a`, `https://github.com.evil.com/o/r/tree/${SHA}/a`, `https://github.com/o/r/tree/${SHA}/%zz`, null]) expect(parseSource(u), String(u)).toBeNull();
  });
});
