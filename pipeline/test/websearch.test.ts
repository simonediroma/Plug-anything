import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { stripMarkdown } from "../plagiarism";
import { braveSearch, checkWeb, distinctiveSentences } from "../websearch";

const FX = join(import.meta.dirname, "fixtures/plagiarism");
const read = (name: string) => readFileSync(join(FX, name), "utf8");
const KEY = "brave-test-not-a-real-key";
const noSleep = async () => {};

// Fake Brave API + web pages. Every query returns the same hits.
function fakeWeb(hits: string[], pages: Record<string, string> = {}, braveStatus = 200) {
  return vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    if (url.host === "api.search.brave.com") {
      if (braveStatus !== 200) return new Response("rate limited", { status: braveStatus });
      return Response.json({ web: { results: hits.map((u) => ({ url: u, title: "t" })) } });
    }
    const page = pages[String(input)];
    if (page === undefined) throw new TypeError("fetch failed");
    return new Response(page, { headers: { "content-type": "text/html" } });
  });
}

describe("distinctiveSentences", () => {
  it("picks at most n quoted sentences, longest-vocabulary first, capped in words", () => {
    const text = stripMarkdown(read("paraphrased.md"));
    const qs = distinctiveSentences(text, 5, 20);
    expect(qs).toHaveLength(5);
    for (const q of qs) {
      expect(q).toMatch(/^"[^"]+"$/);
      expect(q.slice(1, -1).split(" ").length).toBeLessThanOrEqual(20);
    }
    expect(new Set(qs).size).toBe(5);
  });

  it("skips headings and very short lines", () => {
    expect(distinctiveSentences("# Sourdough\n\nShort one.\n", 5, 20)).toEqual([]);
  });
});

describe("braveSearch", () => {
  it("sends the query with the subscription token and returns http(s) URLs", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () =>
      Response.json({ web: { results: [{ url: "https://a.example/" }, { url: "javascript:alert(1)" }, { url: "http://b.example/" }] } }),
    );
    expect(await braveSearch('"a b c"', { key: KEY, fetch: fetchFn, count: 3 })).toEqual(["https://a.example/", "http://b.example/"]);
    const [input, init] = fetchFn.mock.calls[0]!;
    const url = new URL(String(input));
    expect(url.origin + url.pathname).toBe("https://api.search.brave.com/res/v1/web/search");
    expect(url.searchParams.get("q")).toBe('"a b c"');
    expect(url.searchParams.get("count")).toBe("3");
    expect(new Headers(init!.headers).get("x-subscription-token")).toBe(KEY);
  });

  it("throws on an API error", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => new Response("no", { status: 429 }));
    await expect(braveSearch("q", { key: KEY, fetch: fetchFn, count: 3 })).rejects.toThrow(/HTTP 429/);
  });
});

describe("checkWeb", () => {
  const copied = stripMarkdown(read("copied.md"));
  const original = stripMarkdown(read("original.md"));

  it("is skipped with a notice when there is no key", async () => {
    const fetchFn = fakeWeb([]);
    const r = await checkWeb(copied, { key: undefined, fetch: fetchFn, sleep: noSleep });
    expect(r).toEqual({ errors: [], warnings: [], notices: ["web check skipped: BRAVE_SEARCH_API_KEY not set"], queries: 0 });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("fails when a hit's page passes the winnowing threshold", async () => {
    const fetchFn = fakeWeb(["https://copy.example/"], { "https://copy.example/": read("source.html") });
    const r = await checkWeb(copied, { key: KEY, fetch: fetchFn, sleep: noSleep });
    expect(r.errors).toEqual([expect.stringMatching(/^plagiarism \(web\): shares \d+% .* with https:\/\/copy\.example\//)]);
    expect(r.queries).toBeLessThanOrEqual(5);
    expect(r.queries).toBeGreaterThan(0);
  });

  it("passes original text; each hit page is fetched once", async () => {
    const fetchFn = fakeWeb(["https://copy.example/"], { "https://copy.example/": read("source.html") });
    const r = await checkWeb(original + "\n" + stripMarkdown(read("paraphrased.md")), { key: KEY, fetch: fetchFn, sleep: noSleep });
    expect(r.errors).toEqual([]);
    expect(r.queries).toBe(5);
    expect(fetchFn.mock.calls.filter(([u]) => String(u) === "https://copy.example/")).toHaveLength(1);
  });

  it("does not re-check cited sources or ignored prefixes", async () => {
    const fetchFn = fakeWeb(["https://cited.example/", "https://hub.example/skills/x"], {});
    const r = await checkWeb(copied, {
      key: KEY,
      fetch: fetchFn,
      sleep: noSleep,
      cited: ["https://cited.example/"],
      ignorePrefixes: ["https://hub.example/"],
    });
    expect(r.errors).toEqual([]);
    expect(fetchFn.mock.calls.every(([u]) => String(u).startsWith("https://api.search.brave.com/"))).toBe(true);
  });

  it("an API error is a warning, and the query still counts", async () => {
    const r = await checkWeb(copied, { key: KEY, fetch: fakeWeb([], {}, 500), sleep: noSleep });
    expect(r.errors).toEqual([]);
    expect(r.warnings[0]).toMatch(/Brave Search failed: HTTP 500/);
    expect(r.queries).toBeGreaterThan(0);
  });

  it("waits between queries (1 query per second)", async () => {
    const sleep = vi.fn(noSleep);
    const r = await checkWeb(original + "\n" + stripMarkdown(read("paraphrased.md")), { key: KEY, fetch: fakeWeb([]), sleep });
    expect(sleep).toHaveBeenCalledTimes(r.queries - 1);
    expect(sleep).toHaveBeenCalledWith(1_100);
  });
});
