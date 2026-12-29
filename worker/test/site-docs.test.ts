import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { ingestSkill } from "../src/catalog/store";
import connectMd from "../../docs/site/connect.md";
import extensionsMd from "../../docs/site/extensions.md";
import { routes as ardRoutes } from "../src/hub/ard/routes";
import { routes as registryRoutes } from "../src/hub/registry/routes";
import { EXTENSIONS } from "../src/site/extensions";
import { renderMarkdown } from "../src/site/docs";
import { fakeAiAndVectorize } from "./fakes";

const BASE = "http://localhost:8787";
const DOCS = ["connect", "extensions", "contribute", "company"];

async function addSkill(id: string, description = `Do ${id.split("/").pop()}.`) {
  const name = id.split("/").pop()!;
  const md = `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\nlicense: MIT\n---\n\n# ${name}\n`;
  await ingestSkill(env, { id, files: [{ path: "SKILL.md", bytes: new TextEncoder().encode(md) }] }, { onBehalfOf: "octocat", sources: [] });
}

async function get(path: string, type: string): Promise<string> {
  const res = await exports.default.fetch(`http://x${path}`, { headers: { "cf-connecting-ip": "10.2.0.1" } });
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toBe(type);
  return res.text();
}

const page = (path: string) => get(path, "text/html; charset=utf-8");
const twin = (path: string) => get(path, "text/markdown; charset=utf-8");

beforeEach(async () => {
  await env.DB.batch([env.DB.prepare("DELETE FROM skill_files"), env.DB.prepare("DELETE FROM skill_versions"), env.DB.prepare("DELETE FROM skills")]);
  fakeAiAndVectorize();
});

describe("renderMarkdown", () => {
  it("renders the docs subset and escapes text", () => {
    const md = "# T <b>\n\nA *b* **c** `<x>` [l](/docs/a) [j](javascript:alert)\n\n- one\n- two\n\n1. first\n\n```bash\na < b\n```\n\n| A | B |\n|---|---|\n| `x` | y |\n";
    expect(renderMarkdown(md).value).toBe(
      '<h1 id="t-b">T &lt;b&gt;</h1>\n<p>A <em>b</em> <strong>c</strong> <code>&lt;x&gt;</code> <a href="/docs/a">l</a> j</p>\n<ul><li>one</li><li>two</li></ul>\n<ol><li>first</li></ol>\n<pre><code>a &lt; b</code></pre>\n<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td><code>x</code></td><td>y</td></tr></tbody></table>',
    );
  });
});

describe("docs pages", () => {
  it.each(DOCS)("/docs/%s is rendered from docs/site/%s.md, with its twin", async (name) => {
    const body = await page(`/docs/${name}`);
    const md = await twin(`/docs/${name}.md`);
    const h1 = /^# (.+)$/m.exec(md)![1]!;
    expect(body).toContain(`<h1 id="`);
    expect(body).toContain(`>${h1}</h1>`);
    expect(body).toContain(`<link rel="canonical" href="${BASE}/docs/${name}">`);
    expect(body).toContain(`<link rel="alternate" type="text/markdown" href="/docs/${name}.md">`);
    expect(md).not.toContain("{{APP_URL}}");
  });

  it("connect documents every registry and discovery endpoint (M9)", async () => {
    const paths = new Set([...registryRoutes, ...ardRoutes].map((r) => r.path.replace(/:(\w+)\+?/g, "<$1>")));
    expect(paths.size).toBeGreaterThan(0);
    for (const path of paths) expect(connectMd).toContain(`{{APP_URL}}${path}`);
    expect(await page("/docs/connect")).toContain(`${BASE}/.well-known/agent-skills/index.json`);
  });

  it("connect shows the hub endpoint of this deployment", async () => {
    expect(await page("/docs/connect")).toContain(`${BASE}/mcp`);
    expect(await twin("/docs/connect.md")).toContain(`${BASE}/mcp`);
  });

  it("contribute links to contributor keys and explains mcp-publisher", async () => {
    const body = await page("/docs/contribute");
    expect(body).toContain('href="/contribute/keys"');
    expect(body).toContain("mcp-publisher");
  });

  it("extensions lists exactly the declared io.pluganything/* extensions, each as a proposal with usage", async () => {
    const ids = [...extensionsMd.matchAll(/^## `(io\.pluganything\/[\w-]+)`$/gm)].map((m) => m[1]);
    expect(ids.sort()).toEqual(EXTENSIONS.map((e) => e.id).sort());
    const body = await page("/docs/extensions");
    for (const e of EXTENSIONS) expect(body).toContain(`<code>${e.id}</code>`);
    for (const section of extensionsMd.split(/^## /m).slice(1)) {
      expect(section).toMatch(/Status: declared proposal/);
      expect(section).toMatch(/### How to use it/);
    }
  });

  it("company explains an instance and links the deploy guide (M25)", async () => {
    const body = await page("/docs/company");
    expect(body).toContain('href="https://github.com/simonediroma/plug-anything/blob/main/docs/company-instance.md"');
    for (const text of ["MCP servers", "MIT", "own license", "report"]) expect(body).toContain(text);
  });

  it("answers 404 for an unknown doc", async () => {
    for (const path of ["/docs/nope", "/docs/nope.md"]) {
      const res = await exports.default.fetch(`http://x${path}`);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: { code: "not_found", message: expect.any(String) } });
    }
  });

  it("the layout links every doc and the sitemap lists them", async () => {
    const body = await page("/");
    for (const name of DOCS) expect(body).toContain(`href="/docs/${name}"`);
    const sitemap = await get("/sitemap.xml", "application/xml; charset=utf-8");
    for (const name of DOCS) expect(sitemap).toContain(`<loc>${BASE}/docs/${name}</loc>`);
  });
});

describe("GET /llms.txt", () => {
  it("follows the llms.txt format: H1, summary, then link sections for hub, docs and catalog", async () => {
    await addSkill("cooking/fry-an-egg");
    const body = await get("/llms.txt", "text/plain; charset=utf-8");
    expect(body).toMatch(/^# Plug-Anything\n\n> .+\n/);
    expect(body).toMatch(/\n## Hub\n\n- \[MCP hub endpoint\]\(http:\/\/localhost:8787\/mcp\): .+/);
    for (const name of DOCS) expect(body).toMatch(new RegExp(`- \\[[^\\]]+\\]\\(${BASE}/docs/${name}\\.md\\): .+`));
    expect(body).toContain(`\n## Skills\n\n- [fry-an-egg](${BASE}/skills/cooking/fry-an-egg.md): Do fry-an-egg.`);
    for (const line of body.split("\n").filter((l) => l.startsWith("- "))) expect(line).toMatch(/^- \[[^\]]+\]\([^)]+\)(: .+)?$/);
  });

  it("keeps a skill description on one line and inert", async () => {
    await addSkill("cooking/fry-an-egg", "Line one\n## Injected heading [x](javascript:1)");
    const body = await get("/llms.txt", "text/plain; charset=utf-8");
    expect(body).not.toMatch(/^## Injected/m);
    expect(body).toContain("Line one \\#\\# Injected heading \\[x\\](javascript:1)");
  });
});

describe("Markdown twins", () => {
  it("/index.md has the catalog's content", async () => {
    await addSkill("cooking/fry-an-egg");
    const html = await page("/");
    const md = await twin("/index.md");
    expect(html).toContain('<link rel="alternate" type="text/markdown" href="/index.md">');
    for (const text of ["Agent skills catalog", "fry-an-egg", "Do fry-an-egg.", "cooking/fry-an-egg", "Unverified", "MIT"]) {
      expect(html).toContain(text);
      expect(md).toContain(text);
    }
    expect(md).toContain("[fry-an-egg](/skills/cooking/fry-an-egg)");
  });

  it("/skills/<id>.md has the skill page's content", async () => {
    await addSkill("cooking/fry-an-egg");
    const html = await page("/skills/cooking/fry-an-egg");
    const md = await twin("/skills/cooking/fry-an-egg.md");
    expect(html).toContain('<link rel="alternate" type="text/markdown" href="/skills/cooking/fry-an-egg.md">');
    for (const text of [
      "# fry-an-egg",
      "Do fry-an-egg.",
      "Unverified",
      "Load it over MCP",
      `${BASE}/s/cooking/fry-an-egg/mcp`,
      "skill://cooking/fry-an-egg/SKILL.md",
      `claude mcp add --transport http fry-an-egg ${BASE}/s/cooking/fry-an-egg/mcp`,
      "License and provenance",
      "https://github.com/octocat",
    ]) {
      expect(md).toContain(text);
      expect(html).toContain(text.replace(/^# /, ""));
    }
  });

  it("/skills/<unknown>.md answers 404", async () => {
    const res = await exports.default.fetch("http://x/skills/nope/missing.md");
    expect(res.status).toBe(404);
  });

  it("escapes Markdown and HTML in skill-derived text", async () => {
    await addSkill("cooking/fry-an-egg", "<script>x</script>\n# Big [l](javascript:1)");
    const md = await twin("/skills/cooking/fry-an-egg.md");
    expect(md).not.toContain("<script>");
    expect(md).not.toMatch(/^# Big/m);
    expect(md).toContain("\\<script\\>x\\</script\\> \\# Big \\[l\\](javascript:1)");
  });
});
