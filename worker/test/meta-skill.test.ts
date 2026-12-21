import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { ingestSkill } from "../src/catalog/store";
import { parseFrontmatter } from "../src/catalog/frontmatter";
import { fakeAiAndVectorize } from "./fakes";
import skillMd from "../../meta-skill/create-a-skill/SKILL.md";
import format from "../../meta-skill/create-a-skill/references/format.md";
import fromHumanToAgent from "../../meta-skill/create-a-skill/references/from-human-to-agent.md";
import templates from "../../meta-skill/create-a-skill/references/templates.md";
import qualitySafetyLicense from "../../meta-skill/create-a-skill/references/quality-safety-license.md";
import submit from "../../meta-skill/create-a-skill/references/submit.md";
import evals from "../../meta-skill/create-a-skill/evals/evals.json";
import provenance from "../../meta-skill/create-a-skill/PROVENANCE.json";

const ID = "create-a-skill";
const REFERENCES: Record<string, string> = {
  "references/format.md": format,
  "references/from-human-to-agent.md": fromHumanToAgent,
  "references/templates.md": templates,
  "references/quality-safety-license.md": qualitySafetyLicense,
  "references/submit.md": submit,
};
const enc = (s: string) => new TextEncoder().encode(s);

function bundle() {
  return [
    { path: "SKILL.md", bytes: enc(skillMd) },
    ...Object.entries(REFERENCES).map(([path, text]) => ({ path, bytes: enc(text) })),
    { path: "evals/evals.json", bytes: enc(JSON.stringify(evals, null, 2)) },
  ];
}

// A small local index: hashed bag-of-words embeddings + cosine similarity, standing in for Workers AI + Vectorize.
function localIndex(fakes: ReturnType<typeof fakeAiAndVectorize>) {
  const DIM = 512;
  const vectors = new Map<string, number[]>();
  const embedText = (text: string) => {
    const v = new Array<number>(DIM).fill(0);
    for (const word of text.toLowerCase().match(/[a-z]{3,}/g) ?? []) {
      let h = 0;
      for (const c of word) h = (h * 31 + c.charCodeAt(0)) % DIM;
      v[h]! += 1;
    }
    const norm = Math.hypot(...v) || 1;
    return v.map((x) => x / norm);
  };
  fakes.embed.mockImplementation((async (_model: string, input: { text: string[] }) => ({ shape: [1, DIM], data: input.text.map(embedText) })) as never);
  fakes.upsert.mockImplementation((async (vs: { id: string; values: number[] }[]) => {
    for (const v of vs) vectors.set(v.id, v.values);
    return { mutationId: "m" };
  }) as never);
  fakes.query.mockImplementation((async (q: number[], opts: { topK: number }) => {
    const matches = [...vectors].map(([id, v]) => ({ id, score: v.reduce((s, x, i) => s + x * q[i]!, 0) }));
    matches.sort((a, b) => b.score - a.score);
    return { matches: matches.slice(0, opts.topK), count: matches.length };
  }) as never);
}

async function addDecoy(id: string, description: string, body: string) {
  const name = id.split("/").pop()!;
  const md = `---\nname: ${name}\ndescription: ${JSON.stringify(description)}\nlicense: MIT\n---\n\n# ${name}\n\n${body}\n`;
  await ingestSkill(env, { id, files: [{ path: "SKILL.md", bytes: enc(md) }] }, { onBehalfOf: "octocat", sources: [] });
}

async function search(query: string): Promise<string[]> {
  const res = await exports.default.fetch("http://x/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "cf-connecting-ip": "10.9.0.1" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search", arguments: { query } } }),
  });
  const text = await res.text();
  const data = text.split("\n").find((l) => l.startsWith("data: "))!;
  const { result } = JSON.parse(data.slice("data: ".length)) as { result: { content: { text: string }[] } };
  return (JSON.parse(result.content[0]!.text) as { results: { id: string }[] }).results.map((r) => r.id);
}

let fakes: ReturnType<typeof fakeAiAndVectorize>;

beforeEach(async () => {
  await env.DB.batch([env.DB.prepare("DELETE FROM skill_scores"), env.DB.prepare("DELETE FROM test_runs"), env.DB.prepare("DELETE FROM skill_files"), env.DB.prepare("DELETE FROM skill_versions"), env.DB.prepare("DELETE FROM skills")]);
  fakes = fakeAiAndVectorize();
});

describe("meta-skill create-a-skill", () => {
  const fm = parseFrontmatter(skillMd) as Record<string, unknown>;

  it("has valid frontmatter: name, MIT license, no allowed-tools (text only)", () => {
    expect(fm.name).toBe(ID);
    expect(fm.license).toBe("MIT");
    expect(typeof fm.description).toBe("string");
    expect((fm.description as string).length).toBeLessThanOrEqual(1024);
    expect(fm).not.toHaveProperty("allowed-tools");
  });

  it("links every reference file, each loaded on demand", () => {
    for (const path of Object.keys(REFERENCES)) expect(skillMd).toContain(`](${path})`);
  });

  it("keeps SKILL.md short (details live in references/)", () => {
    expect(skillMd.split("\n").length).toBeLessThanOrEqual(80);
  });

  it("states that skills start unverified and how verified is earned", () => {
    expect(skillMd).toMatch(/unverified/);
    expect(skillMd).toMatch(/verified/);
    expect(skillMd).toMatch(/measured test/i);
  });

  it("covers each required topic in its own reference", () => {
    expect(format).toMatch(/SEP-2640/);
    expect(format).toMatch(/512 files/);
    expect(format).toMatch(/16 MiB/);
    expect(fromHumanToAgent).toMatch(/local/i);
    expect(fromHumanToAgent).toMatch(/dynamic/i);
    expect(templates).toMatch(/cognitive procedure/i);
    expect(templates).toMatch(/embodied/i);
    expect(templates).toMatch(/discipline/i);
    expect(qualitySafetyLicense).toMatch(/own words/i);
    expect(qualitySafetyLicense).toMatch(/sources/i);
    for (const spdx of ["MIT", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "CC-BY-4.0", "CC0-1.0"]) expect(qualitySafetyLicense).toContain(spdx);
    expect(submit).toMatch(/PROVENANCE\.json/);
    expect(submit).toMatch(/evals\/evals\.json/);
    expect(submit).toMatch(/pull request/i);
  });

  it("has evals with prompts and assertions", () => {
    const { skill_name, evals: cases } = evals as { skill_name: string; evals: { prompt: string; assertions: string[] }[] };
    expect(skill_name).toBe(ID);
    expect(cases.length).toBeGreaterThanOrEqual(3);
    for (const c of cases) {
      expect(c.prompt.length).toBeGreaterThan(0);
      expect(c.assertions.length).toBeGreaterThan(0);
    }
  });

  it("is ingested like any other skill and served over SEP-2640", async () => {
    const result = await ingestSkill(env, { id: ID, files: bundle() }, provenance as never);
    expect(result.created).toBe(true);
    const res = await exports.default.fetch(`http://x/s/${ID}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "cf-connecting-ip": "10.9.0.2" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "resources/read", params: { uri: `skill://${ID}/references/submit.md` } }),
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("PROVENANCE.json");
  });

  it("is in the top 3 of search for 'create a skill' (local index)", async () => {
    localIndex(fakes);
    await addDecoy("cooking/fry-an-egg", "Fry an egg in a pan. Use when asked to cook an egg.", "Heat oil, crack the egg, cook until the white is opaque.");
    await addDecoy("martial-arts/kung-fu", "Teach kung-fu stances and techniques. Use when asked about kung-fu training.", "Horse stance, balance, centre of gravity, safety first.");
    await addDecoy("writing/create-a-blog-post", "Create a blog post from notes. Use when asked to write a blog article.", "Outline, draft, edit, publish the post.");
    await addDecoy("dev/write-unit-tests", "Write unit tests for a function. Use when asked to add tests.", "Arrange, act, assert; one behaviour per test.");
    await addDecoy("marketing/create-a-landing-page", "Create a landing page for a product launch.", "Headline, benefits, call to action, form.");
    await ingestSkill(env, { id: ID, files: bundle() }, provenance as never);
    const ids = await search("create a skill");
    expect(ids.slice(0, 3)).toContain(ID);
  });
});
