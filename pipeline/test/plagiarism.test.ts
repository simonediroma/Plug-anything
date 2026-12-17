import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { config } from "../config";
import { checkCitedSources, compare, fetchSource, htmlToText, plagiarismTargets, readSkillText, stripMarkdown } from "../plagiarism";

const FX = join(import.meta.dirname, "fixtures/plagiarism");
const read = (name: string) => readFileSync(join(FX, name), "utf8");
const SOURCE = htmlToText(read("source.html"));
const skill = (name: string) => stripMarkdown(read(name));
const cfg = config.plagiarism;

function pageServer(pages: Record<string, Response | (() => Response)>) {
  return vi.fn<typeof fetch>(async (input) => {
    const page = pages[String(input)];
    if (!page) throw new TypeError("fetch failed");
    return typeof page === "function" ? page() : page;
  });
}
const html = (body: string) => new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } });

describe("compare (winnowing)", () => {
  it("fails a copied skill on shared fingerprints", () => {
    const r = compare(skill("copied.md"), SOURCE, cfg);
    expect(r.sharedRatio).toBeGreaterThan(cfg.maxSharedRatio);
  });

  it("passes a close paraphrase", () => {
    const r = compare(skill("paraphrased.md"), SOURCE, cfg);
    expect(r.sharedRatio).toBeLessThanOrEqual(cfg.maxSharedRatio);
    expect(r.longRun).toBe(false);
  });

  it("passes an original skill", () => {
    const r = compare(skill("original.md"), SOURCE, cfg);
    expect(r.sharedRatio).toBeLessThan(0.05);
    expect(r.longRun).toBe(false);
  });

  it("fails a mostly original skill that embeds a run of ≥ 50 identical words", () => {
    const run = SOURCE.split(/\s+/).slice(40, 95).join(" ");
    const text = `${skill("original.md")}\n${skill("paraphrased.md")}\n${run}`;
    const r = compare(text, SOURCE, cfg);
    expect(r.sharedRatio).toBeLessThanOrEqual(cfg.maxSharedRatio);
    expect(r.longRun).toBe(true);
  });

  it("a run of 49 words is not a long run", () => {
    const run = SOURCE.split(/\s+/).slice(40, 89).join(" ");
    expect(compare(`${skill("original.md")}\n${run}`, SOURCE, cfg).longRun).toBe(false);
  });

  it("is case and punctuation insensitive", () => {
    const shouting = skill("copied.md").toUpperCase().replace(/,/g, " ;");
    expect(compare(shouting, SOURCE, cfg).sharedRatio).toBeGreaterThan(cfg.maxSharedRatio);
  });

  it("an empty skill shares nothing", () => {
    expect(compare("", SOURCE, cfg)).toEqual({ sharedRatio: 0, longRun: false });
  });
});

describe("stripMarkdown / readSkillText", () => {
  it("drops frontmatter and fenced code", () => {
    const t = stripMarkdown(read("original.md"));
    expect(t).not.toMatch(/license: MIT/);
    expect(t).not.toMatch(/flour 500 g/);
    expect(t).toMatch(/Plan the bake backwards/);
  });

  it("reads Markdown and text files, skipping LICENSE, scripts/ and PROVENANCE.json", () => {
    const dir = mkdtempSync(join(tmpdir(), "plag-"));
    mkdirSync(join(dir, "references"));
    mkdirSync(join(dir, "scripts"));
    writeFileSync(join(dir, "SKILL.md"), "---\nname: x\n---\nskill body");
    writeFileSync(join(dir, "references", "notes.md"), "reference body");
    writeFileSync(join(dir, "references", "extra.txt"), "text body");
    writeFileSync(join(dir, "LICENSE"), "Permission is hereby granted, free of charge");
    writeFileSync(join(dir, "LICENSE.md"), "license body");
    writeFileSync(join(dir, "scripts", "run.md"), "script body");
    writeFileSync(join(dir, "PROVENANCE.json"), '{"sources":[]}');
    const t = readSkillText(dir);
    expect(t).toMatch(/skill body/);
    expect(t).toMatch(/reference body/);
    expect(t).toMatch(/text body/);
    expect(t).not.toMatch(/Permission|license body|script body|sources/);
  });
});

describe("htmlToText", () => {
  it("keeps visible text, drops scripts, styles and tags, decodes entities", () => {
    const t = htmlToText(read("source.html"));
    expect(t).toMatch(/A sourdough starter is a living culture/);
    expect(t).toMatch(/Home · Recipes/);
    expect(t).not.toMatch(/analytics|font-family|<p>/);
    expect(htmlToText("a &amp; b &lt;c&gt; &#39;d&#x27; &quot;e&quot;&nbsp;f")).toBe("a & b <c> 'd' \"e\" f");
  });
});

describe("fetchSource", () => {
  const limits = config.sources;

  it("returns the text of an HTML page", async () => {
    const r = await fetchSource("https://a.example/p", pageServer({ "https://a.example/p": html("<p>hello</p>") }), limits);
    expect(r).toEqual({ text: "hello" });
  });

  it("accepts plain text and Markdown", async () => {
    const plain = new Response("plain words", { headers: { "content-type": "text/plain" } });
    expect(await fetchSource("https://a.example/t", pageServer({ "https://a.example/t": plain }), limits)).toEqual({ text: "plain words" });
  });

  it("rejects other content types with a warning", async () => {
    const pdf = new Response("%PDF", { headers: { "content-type": "application/pdf" } });
    const r = await fetchSource("https://a.example/f.pdf", pageServer({ "https://a.example/f.pdf": pdf }), limits);
    expect(r).toEqual({ warning: expect.stringMatching(/not text or HTML \(application\/pdf\)/) });
  });

  it("warns on HTTP errors and network failures", async () => {
    const fetchFn = pageServer({ "https://a.example/404": new Response("no", { status: 404 }) });
    expect(await fetchSource("https://a.example/404", fetchFn, limits)).toEqual({ warning: expect.stringMatching(/HTTP 404/) });
    expect(await fetchSource("https://down.example/", fetchFn, limits)).toEqual({ warning: expect.stringMatching(/unreachable/) });
  });

  it("passes a 10 s timeout signal", async () => {
    const fetchFn = pageServer({ "https://a.example/p": html("x") });
    const timeout = vi.spyOn(AbortSignal, "timeout");
    await fetchSource("https://a.example/p", fetchFn, limits);
    expect(timeout).toHaveBeenCalledWith(10_000);
    const init = fetchFn.mock.calls[0]![1]!;
    expect(init.signal).toBeInstanceOf(AbortSignal);
    timeout.mockRestore();
  });

  it("warns on a timeout", async () => {
    const fetchFn = vi.fn<typeof fetch>(async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    });
    expect(await fetchSource("https://slow.example/", fetchFn, limits)).toEqual({ warning: expect.stringMatching(/timed out after 10 s/) });
  });

  it("reads at most 2 MiB", async () => {
    const big = "word ".repeat(1024 * 1024); // 5 MiB
    const fetchFn = pageServer({ "https://a.example/big": () => new Response(big, { headers: { "content-type": "text/plain" } }) });
    const r = await fetchSource("https://a.example/big", fetchFn, limits);
    expect("text" in r && r.text.length).toBeLessThanOrEqual(2 * 1024 * 1024);
    expect("text" in r && r.text.length).toBeGreaterThan(1024 * 1024);
  });
});

describe("checkCitedSources", () => {
  it("fails when a cited source shares too much", async () => {
    const fetchFn = pageServer({ "https://bread.example/": html(read("source.html")) });
    const r = await checkCitedSources(skill("copied.md"), ["https://bread.example/"], { fetch: fetchFn });
    expect(r.errors).toEqual([expect.stringMatching(/^plagiarism: shares \d+% of its fingerprints.* with https:\/\/bread\.example\/ \(max 30% shared\)$/)]);
    expect(r.warnings).toEqual([]);
  });

  it("fails on a long identical run", async () => {
    const run = SOURCE.split(/\s+/).slice(40, 95).join(" ");
    const fetchFn = pageServer({ "https://bread.example/": html(read("source.html")) });
    const r = await checkCitedSources(`${skill("original.md")}\n${skill("paraphrased.md")}\n${run}`, ["https://bread.example/"], { fetch: fetchFn });
    expect(r.errors).toEqual([expect.stringMatching(/run of ≥ 50 identical words with https:\/\/bread\.example\//)]);
  });

  it("passes original text, and an unreachable source is a warning, not a failure", async () => {
    const fetchFn = pageServer({ "https://bread.example/": html(read("source.html")) });
    const r = await checkCitedSources(skill("original.md"), ["https://bread.example/", "https://gone.example/"], { fetch: fetchFn });
    expect(r.errors).toEqual([]);
    expect(r.warnings).toEqual([expect.stringMatching(/^source https:\/\/gone\.example\/ skipped: unreachable/)]);
  });

  it("fetches each source once, one hop only", async () => {
    const fetchFn = pageServer({ "https://bread.example/": html('<a href="https://other.example/">more</a>') });
    await checkCitedSources("text", ["https://bread.example/", "https://bread.example/"], { fetch: fetchFn });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});

describe("plagiarismTargets", () => {
  const dirWith = (prov: string) => {
    const dir = mkdtempSync(join(tmpdir(), "tgt-"));
    writeFileSync(join(dir, "PROVENANCE.json"), prov);
    return dir;
  };

  it("reads cited sources from PROVENANCE.json", () => {
    expect(plagiarismTargets(dirWith('{"onBehalfOf":"octocat","sources":["https://a.example/"]}'))).toEqual({ sources: ["https://a.example/"], ignorePrefixes: [] });
  });

  it("a conversion may copy its origin repo: those URLs are not checked", () => {
    const prov = JSON.stringify({
      onBehalfOf: "octocat",
      sources: ["https://github.com/acme/skills", "https://github.com/acme/skills/blob/x/SKILL.md", "https://github.com/acme/skills-evil", "https://b.example/"],
      origin: { repo: "acme/skills", commit: "0123456789abcdef0123456789abcdef01234567" },
    });
    expect(plagiarismTargets(dirWith(prov))).toEqual({
      sources: ["https://github.com/acme/skills-evil", "https://b.example/"],
      ignorePrefixes: ["https://github.com/acme/skills/", "https://raw.githubusercontent.com/acme/skills/"],
    });
  });

  it("is null without a valid PROVENANCE.json (the M5 checks report it)", () => {
    expect(plagiarismTargets(dirWith("not json"))).toBeNull();
    expect(plagiarismTargets(mkdtempSync(join(tmpdir(), "tgt-")))).toBeNull();
  });
});
