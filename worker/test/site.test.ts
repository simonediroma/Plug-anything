import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { ingestSkill } from "../src/catalog/store";
import { IMPORTER_LOGIN, type Provenance } from "../src/catalog/provenance";
import { html, raw } from "../src/site/html";
import { htmlPage } from "../src/site/layout";
import { fakeAiAndVectorize, seedScore } from "./fakes";

let fakes: ReturnType<typeof fakeAiAndVectorize>;
let ipCounter = 0;

function skillMd(name: string, description: string): string {
  return `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\nlicense: MIT\n---\n\n# ${name}\n`;
}

async function addSkill(id: string, opts: { description?: string; verified?: boolean; provenance?: Partial<Provenance> } = {}) {
  const name = id.split("/").pop()!;
  const files = [{ path: "SKILL.md", bytes: new TextEncoder().encode(skillMd(name, opts.description ?? `Do ${name}.`)) }];
  await ingestSkill(env, { id, files }, { onBehalfOf: "simonediroma", sources: [], ...opts.provenance });
  if (opts.verified) await seedScore(id);
}

function get(path: string, ip = `10.1.0.${++ipCounter % 250}`): Promise<Response> {
  return exports.default.fetch(`http://x${path}`, { headers: { "cf-connecting-ip": ip } });
}

async function page(path: string): Promise<string> {
  const res = await get(path);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe("text/html; charset=utf-8");
  return res.text();
}

function jsonLd(body: string): unknown {
  const m = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(body);
  return JSON.parse(m![1]!);
}

beforeEach(async () => {
  await env.DB.batch(
    ["skill_scores", "test_runs", "skill_files", "skill_versions", "skills"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
  );
  fakes = fakeAiAndVectorize();
});

describe("html template", () => {
  it("escapes interpolated values, not nested templates", () => {
    const inner = html`<b>${"<i>"}</b>`;
    expect(html`<p title="${`"'&`}">${inner}${["<a>", html`<br>`]}${null}${undefined}${false}</p>`.value).toBe(
      "<p title=\"&quot;&#39;&amp;\"><b>&lt;i&gt;</b>&lt;a&gt;<br></p>",
    );
    expect(html`${raw("<x>")}`.value).toBe("<x>");
  });
});

describe("GET / — catalog", () => {
  it("lists skills, verified first, linking each skill page", async () => {
    await addSkill("cooking/boil-water");
    await addSkill("cooking/fry-an-egg", { verified: true });
    const body = await page("/");
    expect(body).toContain('href="/skills/cooking/boil-water"');
    expect(body.indexOf("fry-an-egg")).toBeLessThan(body.indexOf("boil-water"));
    expect(body).toMatch(/<form[^>]*action="\/"[^>]*method="get"/);
    expect(body).toContain('name="q"');
  });

  it("searches with ?q= without JS, in the hub's ranking order", async () => {
    await addSkill("cooking/boil-water");
    await addSkill("cooking/fry-an-egg");
    await addSkill("cooking/slice-bread");
    fakes.query.mockResolvedValue({ matches: [{ id: "cooking/fry-an-egg", score: 0.9 }, { id: "cooking/boil-water", score: 0.5 }], count: 2 } as never);
    const body = await page("/?q=eggs");
    expect(fakes.embed).toHaveBeenLastCalledWith(expect.anything(), { text: ["eggs"] });
    expect(body.indexOf("fry-an-egg")).toBeLessThan(body.indexOf("boil-water"));
    expect(body).not.toContain("slice-bread");
    expect(body).toContain('value="eggs"');
    expect(body).toContain('name="robots" content="noindex"');
  });

  it("escapes the query and reports no results", async () => {
    const body = await page(`/?q=${encodeURIComponent('<script>x</script>"')}`);
    expect(body).not.toContain("<script>x");
    expect(body).toContain("&lt;script&gt;x&lt;/script&gt;&quot;");
    expect(body).toContain("No skills found");
  });

  it("rate limits searches per IP", async () => {
    // One fixed rate-limit window: requests straddling a minute boundary would reset the count.
    const now = vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
    onTestFinished(() => now.mockRestore());
    vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2026, 11, 17, 12, 0, 30)); // one fixed-window minute
    for (let i = 0; i < 30; i++) expect((await get(`/?q=rl${i}`, "10.9.9.9")).status).toBe(200);
    const res = await get("/?q=rl-last", "10.9.9.9");
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: { code: "rate_limited", message: expect.any(String) } });
  });

  it("serves cached pages until an ingest changes the catalog", async () => {
    await addSkill("cooking/boil-water");
    expect(await page("/")).toContain("boil-water");
    await env.DB.prepare("UPDATE skills SET description = 'changed in place'").run();
    expect(await page("/")).not.toContain("changed in place");
    await addSkill("cooking/fry-an-egg");
    const body = await page("/");
    expect(body).toContain("fry-an-egg");
    expect(body).toContain("changed in place");
  });
});

describe("GET /skills/<id> — skill page", () => {
  it("shows an unverified skill with label, license, attribution, provenance and install hint", async () => {
    await addSkill("cooking/fry-an-egg", {
      provenance: {
        onBehalfOf: "octocat",
        createdByAgent: "claude-code",
        origin: { repo: "acme/skills", commit: "a".repeat(40) },
        sources: ["https://example.com/eggs"],
      },
    });
    const body = await page("/skills/cooking/fry-an-egg");
    expect(body).toContain("<h1>fry-an-egg</h1>");
    expect(body).toContain("Do fry-an-egg.");
    expect(body).toContain("Unverified");
    expect(body).toContain("scanned, not guaranteed");
    expect(body).not.toMatch(/Measured scores/);
    expect(body).toContain("MIT");
    expect(body).toContain('href="https://github.com/octocat"');
    expect(body).toContain("claude-code");
    expect(body).toContain(`href="https://github.com/acme/skills/tree/${"a".repeat(40)}"`);
    expect(body).toContain('href="https://example.com/eggs"');
    expect(body).toContain("http://localhost:8787/s/cooking/fry-an-egg/mcp");
    expect(body).toContain("claude mcp add --transport http fry-an-egg http://localhost:8787/s/cooking/fry-an-egg/mcp");
    expect(body).toContain("skill://cooking/fry-an-egg/SKILL.md");
  });

  it("shows origin repository and commit for an imported skill, and links the importer App (M13)", async () => {
    await addSkill("imported/acme/brew-tea", {
      provenance: { onBehalfOf: IMPORTER_LOGIN, createdByAgent: "importer", origin: { repo: "Acme/skills", commit: "b".repeat(40) }, sources: [] },
    });
    const body = await page("/skills/imported/acme/brew-tea");
    expect(body).toContain(`href="https://github.com/Acme/skills/tree/${"b".repeat(40)}"`);
    expect(body).toContain("<code>bbbbbbb</code>");
    expect(body).toContain(`href="https://github.com/apps/${IMPORTER_LOGIN.slice(0, -"[bot]".length)}"`);
    expect(body).toContain("importer");
  });

  it("CR-7: one table row per model and kind, with tasks and their origin, skill use and tokens; no average", async () => {
    await addSkill("cooking/fry-an-egg", { verified: true });
    await seedScore("cooking/fry-an-egg", { model: "openai:gpt-5-mini", with: 60, without: 50, origin: "author", tasks: 1, skillUse: null, tokens: [900, 700] });
    const body = await page("/skills/cooking/fry-an-egg");
    expect(body).toContain("Verified");
    expect(body).not.toContain("scanned, not guaranteed");
    expect(body).toMatch(/<table class="scores">\s*<caption>Measured scores per model[^<]*no average across models<\/caption>/);
    expect(body).toContain('<th scope="col">Model</th>');
    expect(body).toMatch(/<th scope="row"><code>anthropic:claude-haiku-5-5<\/code><\/th>\s*<td>text<\/td>\s*<td>80<\/td>\s*<td>40<\/td>\s*<td>3 tasks, generated from the skill<\/td>\s*<td>67%<\/td>\s*<td>3600 with \/ 3000 without<\/td>/);
    expect(body).toMatch(/<code>openai:gpt-5-mini<\/code><\/th>\s*<td>text<\/td>\s*<td>60<\/td>\s*<td>50<\/td>\s*<td>1 task, written by the author<\/td>\s*<td>not measured<\/td>\s*<td>900 with \/ 700 without<\/td>/);
    expect(body).not.toMatch(/\b70\b/); // no cross-model average of 80 and 60
    const md = await (await get("/skills/cooking/fry-an-egg.md")).text();
    expect(md).toContain("| Model | Kind | With the skill | Without | Tasks | Skill use | Tokens |");
    expect(md).toContain("| `anthropic:claude-haiku-5-5` | text | 80 | 40 | 3 tasks, generated from the skill | 67% | 3600 with / 3000 without |");
    expect(md).toContain("| `openai:gpt-5-mini` | text | 60 | 50 | 1 task, written by the author | not measured | 900 with / 700 without |");
  });

  it("CR-5: a behaviour row carries its declaration on the page and the Markdown twin", async () => {
    await addSkill("cooking/fry-an-egg", { verified: true });
    await seedScore("cooking/fry-an-egg", { kind: "behaviour", with: 90, without: 30, origin: "generated-from-skill" });
    const body = await page("/skills/cooking/fry-an-egg");
    expect(body).toMatch(/<td>behaviour \(simulated tools — no physics, no robot\)<\/td>\s*<td>90<\/td>\s*<td>30<\/td>\s*<td>3 scenarios, generated from the skill<\/td>/);
    const md = await (await get("/skills/cooking/fry-an-egg.md")).text();
    expect(md).toContain("| `anthropic:claude-haiku-5-5` | behaviour (simulated tools — no physics, no robot) | 90 | 30 | 3 scenarios, generated from the skill |");
  });

  it("no score, no table", async () => {
    await addSkill("cooking/boil-water");
    expect(await page("/skills/cooking/boil-water")).not.toContain("Measured scores");
  });

  it("answers 404 for an unknown skill", async () => {
    const res = await get("/skills/nope/missing");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "not_found", message: expect.any(String) } });
  });
});

describe("escaping skill-derived text", () => {
  it("never emits a description's <script> unescaped, in HTML or JSON-LD", async () => {
    const evil = '<script>alert(1)</script></script><img src=x onerror="alert(2)">';
    await addSkill("cooking/fry-an-egg", { description: evil });
    for (const path of ["/", "/skills/cooking/fry-an-egg"]) {
      const body = await page(path);
      expect(body).not.toContain("<script>alert");
      expect(body).not.toContain("<img src=x");
      expect(body).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
      expect(JSON.stringify(jsonLd(body))).toContain("<script>alert(1)");
    }
  });
});

describe("SEO", () => {
  it("every page has title, description, canonical, OG and SoftwareSourceCode JSON-LD", async () => {
    await addSkill("cooking/fry-an-egg");
    for (const [path, canonical] of [
      ["/", "http://localhost:8787/"],
      ["/skills/cooking/fry-an-egg", "http://localhost:8787/skills/cooking/fry-an-egg"],
    ]) {
      const body = await page(path!);
      expect(body).toMatch(/<html lang="en">/);
      expect(body).toMatch(/<title>[^<]+<\/title>/);
      expect(body).toMatch(/<meta name="description" content="[^"]+">/);
      expect(body).toContain(`<link rel="canonical" href="${canonical}">`);
      for (const p of ["og:title", "og:description", "og:type", "og:site_name"]) expect(body).toMatch(new RegExp(`<meta property="${p}" content="[^"]+">`));
      expect(body).toContain(`<meta property="og:url" content="${canonical}">`);
      expect(body).toContain('<link rel="icon" href="/favicon.svg" type="image/svg+xml">');
      expect(body).toContain('<link rel="apple-touch-icon" href="/apple-touch-icon.png">');
      expect(JSON.stringify(jsonLd(body))).toContain('"@type":"SoftwareSourceCode"');
    }
  });

  it("the skill page JSON-LD describes the skill", async () => {
    await addSkill("cooking/fry-an-egg");
    expect(jsonLd(await page("/skills/cooking/fry-an-egg"))).toMatchObject({
      "@context": "https://schema.org",
      "@type": "SoftwareSourceCode",
      name: "fry-an-egg",
      description: "Do fry-an-egg.",
      url: "http://localhost:8787/skills/cooking/fry-an-egg",
      license: "https://spdx.org/licenses/MIT.html",
    });
  });

  it("serves sitemap.xml with the home page and every skill page", async () => {
    await addSkill("cooking/fry-an-egg");
    const res = await get("/sitemap.xml");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/xml; charset=utf-8");
    const body = await res.text();
    expect(body).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(body).toContain("<loc>http://localhost:8787/</loc>");
    expect(body).toMatch(/<url><loc>http:\/\/localhost:8787\/skills\/cooking\/fry-an-egg<\/loc><lastmod>\d{4}-\d\d-\d\d<\/lastmod><\/url>/);
  });

  it("serves robots.txt pointing to the sitemap", async () => {
    const res = await get("/robots.txt");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    const body = await res.text();
    expect(body).toContain("User-agent: *");
    expect(body).toContain("Disallow: /admin/");
    expect(body).toContain("Sitemap: http://localhost:8787/sitemap.xml");
  });

  it("sends a strict CSP that allows only same-origin assets", async () => {
    const res = await get("/");
    expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(res.headers.get("content-security-policy")).toContain("script-src 'self'");
    expect(res.headers.get("content-security-policy")).not.toContain("cloudflareinsights");
    expect(await res.text()).not.toContain("beacon.min.js");
  });

  it("adds the Web Analytics beacon and its origins only when the token is set", async () => {
    const res = htmlPage({ ...env, CF_WEB_ANALYTICS_TOKEN: "abc123" } as unknown as Env,
      { title: "t", description: "d", path: "/", jsonLd: {} }, html`<p>x</p>`);
    const csp = res.headers.get("content-security-policy")!;
    expect(csp).toContain("script-src 'self' https://static.cloudflareinsights.com;");
    expect(csp).toContain("connect-src https://cloudflareinsights.com;");
    expect(await res.text()).toContain('data-cf-beacon="{&quot;token&quot;:&quot;abc123&quot;}"');
  });
});

describe("GET /benchmarks/:name — suite ranking (M17)", () => {
  const SUITE = {
    name: "walking",
    version: "1.0",
    description: "Walking <tasks>.",
    approvedBy: "simonediroma",
    items: [{ id: "t1", prompt: "P", assertions: ["a"] }],
  };
  async function seedSuite(id: string, model: string, scoreWith: number, version = "1.0") {
    await seedScore(id, { model, with: scoreWith, without: 30, tasks: 1, origin: `suite:walking@${version}` });
    await env.DB.prepare("UPDATE skill_scores SET runs = 5, with_low = ?, with_high = ?, without_low = 20, without_high = 40 WHERE skill_id = ?")
      .bind(scoreWith - 5, scoreWith + 5, id)
      .run();
  }
  beforeEach(async () => {
    const { config } = await import("../src/tests/suites/bundled");
    const { BUNDLED } = await import("../src/tests/suites/bundled");
    config.files = [SUITE, { ...SUITE, version: "2.0", approvedBy: undefined }];
    onTestFinished(() => {
      config.files = BUNDLED;
    });
  });

  it("ranks skills by measured score within the same suite version and model, with interval and runs", async () => {
    await addSkill("walking/slow");
    await addSkill("walking/fast");
    await addSkill("walking/other-model");
    await addSkill("walking/no-suite", { verified: true });
    await seedSuite("walking/slow", "anthropic:claude-haiku-5-5", 60);
    await seedSuite("walking/fast", "anthropic:claude-haiku-5-5", 90);
    await seedSuite("walking/other-model", "openai:gpt-5-mini", 95);
    const body = await page("/benchmarks/walking");
    expect(body).toContain("<h1>Benchmark suite walking</h1>");
    expect(body).toContain("Walking &lt;tasks&gt;.");
    // One table per (version, model, kind), each with a caption and header cells.
    expect(body).toContain("<caption>walking@1.0 on anthropic:claude-haiku-5-5, text</caption>");
    expect(body).toContain("<caption>walking@1.0 on openai:gpt-5-mini, text</caption>");
    expect(body).toContain('<th scope="col">Rank</th>');
    const haiku = body.slice(body.indexOf("claude-haiku-5-5, text"), body.indexOf("gpt-5-mini, text"));
    expect(haiku.indexOf("walking/fast")).toBeLessThan(haiku.indexOf("walking/slow"));
    expect(haiku).toContain("90 (95% interval 85–95)");
    expect(haiku).toContain("1 task × 5 runs, benchmark suite walking@1.0");
    expect(body).not.toContain("no-suite");
    // Only approved versions are listed.
    expect(body).toContain("Version 1.0: 1 text item, approved by simonediroma.");
    expect(body).not.toContain("Version 2.0");
  });

  it("has a Markdown twin with the same ranking", async () => {
    await addSkill("walking/fast");
    await seedSuite("walking/fast", "anthropic:claude-haiku-5-5", 90);
    const res = await get("/benchmarks/walking.md");
    expect(res.status).toBe(200);
    const md = await res.text();
    expect(md).toContain("# Benchmark suite walking");
    expect(md).toContain("| 1 | [fast](http://localhost:8787/skills/walking/fast) | 90 (95% interval 85–95) | 30 (95% interval 20–40) |");
  });

  it("serves the suite file (latest approved, or a named approved version), and 404s unknown suites", async () => {
    expect(await (await get("/benchmarks/walking/suite.json")).json()).toEqual(SUITE);
    expect((await get("/benchmarks/walking/1.0/suite.json")).status).toBe(200);
    expect((await get("/benchmarks/walking/2.0/suite.json")).status).toBe(404); // not approved
    const res = await get("/benchmarks/baking");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "not_found", message: "No such benchmark suite" } });
  });
});
