import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { ingestSkill } from "../src/catalog/store";
import { fakeAiAndVectorize } from "./fakes";

const enc = (s: string) => new TextEncoder().encode(s);
const MD = "---\nname: kung-fu\ndescription: Teach kung-fu.\nlicense: MIT\n---\n\n# Kung-fu\n\nSee [physics](references/physics.md). <script>alert(1)</script>\n";
let ip = 0;
const get = (path: string) => exports.default.fetch(`http://x${path}`, { headers: { "cf-connecting-ip": `10.9.0.${++ip % 250}` } });

async function add(id = "martial-arts/kung-fu", md = MD) {
  await ingestSkill(env, { id, files: [{ path: "SKILL.md", bytes: enc(md) }, { path: "references/physics.md", bytes: enc("P") }] }, {
    onBehalfOf: "o",
    sources: [],
  });
}

describe("GET /skills/:id+/export/:format (M15)", () => {
  beforeEach(async () => {
    fakeAiAndVectorize();
    await env.DB.batch(["skill_files", "skill_versions", "skills"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  });

  it("downloads a Cursor rule as an attachment, links resolved to served files", async () => {
    await add();
    const res = await get("/skills/martial-arts/kung-fu/export/cursor");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="kung-fu.mdc"');
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const text = await res.text();
    expect(text).toContain("alwaysApply: false");
    expect(text).toContain("[physics](http://localhost:8787/.well-known/agent-skills/kung-fu/references/physics.md)");
  });

  it("serves skill content verbatim as a download, never as a page", async () => {
    await add();
    const res = await get("/skills/martial-arts/kung-fu/export/system-prompt");
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    expect(await res.text()).toContain("<script>alert(1)</script>");
  });

  it("puts warnings in a header", async () => {
    await add("martial-arts/kung-fu", MD + "[gone](references/gone.md)\n");
    const res = await get("/skills/martial-arts/kung-fu/export/agents-md");
    // A distinct name, so a download never lands on the user's own AGENTS.md; no body-link warnings for an entry.
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="kung-fu.agents.md"');
    expect(res.headers.get("x-export-warnings")).toBeNull();
    const res2 = await get("/skills/martial-arts/kung-fu/export/system-prompt");
    // Codes only: skill text never reaches a header.
    expect(res2.headers.get("x-export-warnings")).toBe("link_not_in_manifest");
  });

  it("unknown skill → 404, unknown format → 400, both in the central error format", async () => {
    await add();
    const a = await get("/skills/nope/missing/export/cursor");
    expect(a.status).toBe(404);
    expect(await a.json()).toEqual({ error: { code: "not_found", message: expect.any(String) } });
    const b = await get("/skills/martial-arts/kung-fu/export/windsurf");
    expect(b.status).toBe(400);
    expect(await b.json()).toEqual({ error: { code: "invalid_request", message: expect.any(String) } });
  });

  it("the skill page still answers, and links the four exports", async () => {
    await add();
    const res = await get("/skills/martial-arts/kung-fu");
    expect(res.status).toBe(200);
    const html = await res.text();
    for (const f of ["cursor", "copilot", "agents-md", "system-prompt"]) expect(html).toContain(`href="/skills/martial-arts/kung-fu/export/${f}"`);
    expect(html).not.toContain("<script>alert(1)</script>");
    const md = await (await get("/skills/martial-arts/kung-fu.md")).text();
    expect(md).toContain("/skills/martial-arts/kung-fu/export/cursor");
    // Both link the docs section that says where each file goes.
    const anchor = "/docs/connect#use-a-skill-in-hosts-without-mcp-skills";
    expect(html).toContain(`href="${anchor}"`);
    expect(md).toContain(`(${anchor})`);
    expect(await (await get("/docs/connect")).text()).toContain('id="use-a-skill-in-hosts-without-mcp-skills"');
  });

  it("a stored SKILL.md missing from R2 is an internal error (500), not a missing skill", async () => {
    await add();
    const { results } = await env.DB.prepare("SELECT sha256 FROM skill_files WHERE path = 'SKILL.md'").all<{ sha256: string }>();
    for (const r of results) await env.SKILL_FILES.delete(`files/${r.sha256}`);
    const res = await get("/skills/martial-arts/kung-fu/export/copilot");
    expect(res.status).toBe(500);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("internal");
  });

  it("a skill that does not own its name gets no file links (kept as text, with a warning)", async () => {
    await add("aaa/kung-fu");
    await add("martial-arts/kung-fu", MD.replace("# Kung-fu", "# Other"));
    const res = await get("/skills/martial-arts/kung-fu/export/system-prompt");
    expect(await res.text()).not.toContain("/.well-known/");
    expect(res.headers.get("x-export-warnings")).toBe("no_file_url");
  });
});
