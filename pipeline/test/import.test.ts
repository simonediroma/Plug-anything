import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { IMPORTER_LOGIN, parseProvenance } from "../../worker/src/catalog/provenance";
import { checkSkill } from "../checks";
import { github } from "../import/github";
import { batchSizes, planImport, prBody, rankSources, readCatalog, summary, writePlan, type Plan } from "../import/importer";
import type { Precheck } from "../import/prechecks";
import { parseSources } from "../import/sources";
import type { BundleFile } from "../../worker/src/catalog/manifest";

const MIT = "MIT License\n\nCopyright (c) 2026 Acme\n\nPermission is hereby granted, free of charge, to any person obtaining a copy";
const GPL = "GNU GENERAL PUBLIC LICENSE Version 3";
const APACHE = "Apache License, Version 2.0";
const NOW = new Date("2026-12-18T00:00:00Z");
const RECENT = "2026-12-01T00:00:00Z";
const OLD = "2025-01-01T00:00:00Z";

type FakeRepo = {
  stars?: number;
  forks?: number;
  pushedAt?: string;
  files: Record<string, string>;
  symlinks?: string[];
  tamper?: string[]; // raw content differs from the tree's blob sha
};

const sha1 = (s: string) => createHash("sha1").update(`blob ${Buffer.byteLength(s)}\0`).update(s).digest("hex");
const commitOf = (repo: string) => createHash("sha1").update(repo).digest("hex");
const skillMd = (name: string, extra = "license: MIT\n") => `---\nname: ${name}\ndescription: Do ${name}.\n${extra}---\n\n# ${name}\n`;

// A fake GitHub: REST API + raw.githubusercontent.com, plus this repo's open PRs. Anything else throws.
function fakeGithub(repos: Record<string, FakeRepo>, openPrs: { login: string; files: string[] }[] = []) {
  return vi.fn<typeof fetch>(async (input) => {
    const url = new URL(String(input));
    const json = (v: unknown) => new Response(JSON.stringify(v), { headers: { "content-type": "application/json" } });
    if (url.hostname === "raw.githubusercontent.com") {
      const [owner, name, commit, ...rest] = url.pathname.slice(1).split("/");
      const repo = repos[`${owner}/${name}`];
      const path = rest.map(decodeURIComponent).join("/");
      if (!repo || commit !== commitOf(`${owner}/${name}`) || !(path in repo.files)) return new Response("404", { status: 404 });
      return new Response(repo.tamper?.includes(path) ? `${repo.files[path]}tampered` : repo.files[path]);
    }
    if (url.hostname !== "api.github.com") throw new Error(`unexpected fetch ${url}`);
    const p = url.pathname;
    let m: RegExpExecArray | null;
    if ((m = /^\/repos\/self\/repo\/pulls$/.exec(p))) {
      const page = Number(url.searchParams.get("page") ?? 1);
      return json(page > 1 ? [] : openPrs.map((pr, i) => ({ number: i + 1, user: { login: pr.login } })));
    }
    if ((m = /^\/repos\/self\/repo\/pulls\/(\d+)\/files$/.exec(p))) {
      const page = Number(url.searchParams.get("page") ?? 1);
      return json(page > 1 ? [] : openPrs[Number(m[1]) - 1]!.files.map((filename) => ({ filename })));
    }
    if ((m = /^\/repos\/([^/]+\/[^/]+)$/.exec(p)) && repos[m[1]!]) {
      const r = repos[m[1]!]!;
      return json({ full_name: m[1], stargazers_count: r.stars ?? 0, forks_count: r.forks ?? 0, pushed_at: r.pushedAt ?? RECENT, default_branch: "main" });
    }
    if ((m = /^\/repos\/([^/]+\/[^/]+)\/commits\/main$/.exec(p)) && repos[m[1]!]) return json({ sha: commitOf(m[1]!) });
    if ((m = /^\/repos\/([^/]+\/[^/]+)\/git\/trees\/([0-9a-f]{40})$/.exec(p)) && repos[m[1]!] && m[2] === commitOf(m[1]!)) {
      const r = repos[m[1]!]!;
      const tree = Object.entries(r.files).map(([path, c]) => ({ path, mode: "100644", type: "blob", sha: sha1(c), size: Buffer.byteLength(c) }));
      for (const path of r.symlinks ?? []) tree.push({ path, mode: "120000", type: "blob", sha: sha1("x"), size: 1 });
      return json({ sha: m[2], tree, truncated: false });
    }
    return new Response("404", { status: 404 });
  });
}

// A repo root with skills/ and meta-skill/, like the checkout the import job runs in.
function repoRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "import-"));
  const egg = join(root, "skills/cooking/fry-an-egg");
  mkdirSync(egg, { recursive: true });
  writeFileSync(join(egg, "SKILL.md"), skillMd("fry-an-egg"));
  writeFileSync(join(egg, "PROVENANCE.json"), JSON.stringify({ onBehalfOf: "simonediroma", sources: [] }));
  mkdirSync(join(root, "meta-skill"), { recursive: true });
  return root;
}

// Stands in for agentskills validate + the static scan (real tools: prechecks.test.ts). Records what it was given.
type Checked = { name: string; files: BundleFile[] };
const passAll = (seen: Checked[] = []): Precheck => (name, files) => (seen.push({ name, files }), null);

async function plan(
  repos: Record<string, FakeRepo>,
  opts: { root?: string; openPrs?: { login: string; files: string[] }[]; max?: number; precheck?: Precheck } = {},
) {
  const root = opts.root ?? repoRoot();
  const fetchFn = fakeGithub(repos, opts.openPrs);
  const gh = github(fetchFn, { self: "self/repo" });
  const sources = Object.keys(repos).map((repo) => ({ repo, path: "skills" }));
  const result = await planImport({ sources, gh, catalog: await readCatalog(root, gh), now: NOW, max: opts.max, precheck: opts.precheck ?? passAll() });
  return { root, fetchFn, result };
}

const reasons = (p: Plan) => p.discards.map((d) => `${d.repo}/${d.path}: ${d.reason}`);

describe("sources.json (M13)", () => {
  it("parses owner/repo with an optional subdirectory", () => {
    expect(parseSources({ sources: [{ repo: "acme/skills" }, { repo: "Beta-1/agent.skills", path: "skills/public" }] })).toEqual([
      { repo: "acme/skills", path: "" },
      { repo: "Beta-1/agent.skills", path: "skills/public" },
    ]);
  });

  it.each([
    [{ sources: [{ repo: "https://github.com/acme/skills" }] }, /repo/],
    [{ sources: [{ repo: "user:token@github.com/acme/skills" }] }, /repo/],
    [{ sources: [{ repo: "acme/skills", path: "../etc" }] }, /path/],
    [{ sources: [{ repo: "acme/skills", path: "/abs" }] }, /path/],
    [{ sources: [{ repo: "acme/skills", ref: "main" }] }, /unknown field/],
    [{ sources: [{ repo: "acme/skills" }, { repo: "acme/skills" }] }, /duplicate/],
    [{ sources: "acme/skills" }, /sources/],
    [{ sources: [], other: [] }, /unknown field/],
  ])("rejects %j", (value, reason) => {
    expect(() => parseSources(value)).toThrow(reason);
  });

  it("the repo's own list is valid (adding a source is one PR to this file)", () => {
    expect(() => parseSources(JSON.parse(readFileSync(join(import.meta.dirname, "../import/sources.json"), "utf8")))).not.toThrow();
  });
});

describe("ranking and batching", () => {
  it("ranks recent sources (push ≤ 120 days) first, then by stars + 2×forks", () => {
    const info = (repo: string, stars: number, forks: number, pushedAt: string) => ({ repo, stars, forks, pushedAt });
    const ranked = rankSources([info("a/old-big", 1000, 100, OLD), info("b/small", 10, 0, RECENT), info("c/forked", 1, 10, RECENT)], NOW);
    expect(ranked.map((r) => r.repo)).toEqual(["c/forked", "b/small", "a/old-big"]);
    expect(rankSources([info("d/edge", 0, 0, "2026-08-20T00:00:00Z"), info("e/past", 5, 0, "2026-08-19T23:59:59Z")], NOW)[0]!.repo).toBe("d/edge");
  });

  it.each([
    [0, []],
    [5, [5]],
    [20, [20]],
    [21, [11, 10]],
    [45, [15, 15, 15]],
    [100, [20, 20, 20, 20, 20]],
  ])("splits %i skills into PRs of 10–20: %j", (n, sizes) => {
    expect(batchSizes(n)).toEqual(sizes);
  });
});

describe("planImport", () => {
  const tea = { "skills/brew-tea/SKILL.md": skillMd("brew-tea", ""), "skills/brew-tea/references/steps.md": "Boil water.", LICENSE: MIT };

  it("converts a skill: imported/<owner>/<name>, license from the origin, LICENSE kept, provenance cites repo and commit", async () => {
    const { root, fetchFn, result } = await plan({ "Acme/skills": { files: tea } });
    expect(result.discards).toEqual([]);
    expect(result.imported.map((s) => s.dir)).toEqual(["skills/imported/acme/brew-tea"]);
    expect(result.batches).toEqual([["skills/imported/acme/brew-tea"]]);
    writePlan(root, result);

    const dir = join(root, "skills/imported/acme/brew-tea");
    expect(readFileSync(join(dir, "SKILL.md"), "utf8")).toBe(skillMd("brew-tea", "license: MIT\n"));
    expect(readFileSync(join(dir, "references/steps.md"), "utf8")).toBe("Boil water.");
    expect(readFileSync(join(dir, "LICENSE"), "utf8")).toBe(MIT);
    const prov = parseProvenance(JSON.parse(readFileSync(join(dir, "PROVENANCE.json"), "utf8")));
    expect(prov).toEqual({
      onBehalfOf: IMPORTER_LOGIN,
      createdByAgent: "importer",
      origin: { repo: "Acme/skills", commit: commitOf("Acme/skills") },
      sources: [`https://github.com/Acme/skills/tree/${commitOf("Acme/skills")}/skills/brew-tea`],
    });
    // The unchanged PR pipeline accepts it, with the importer as PR author.
    expect(await checkSkill(dir, { author: IMPORTER_LOGIN, fetch: fetchFn })).toEqual([]);
  });

  it("keeps a skill's own allowed license when it matches the origin", async () => {
    const { result } = await plan({ "acme/skills": { files: { ...tea, "skills/brew-tea/SKILL.md": skillMd("brew-tea", "license: Apache-2.0\n"), LICENSE: APACHE } } });
    expect(result.imported).toHaveLength(1);
  });

  it("discards with reason license: origin not allowlisted, no LICENSE, or a different license in the skill", async () => {
    const { result } = await plan({
      "gpl/skills": { files: { ...tea, LICENSE: GPL } },
      "none/skills": { files: { "skills/brew-tea/SKILL.md": skillMd("brew-tea", "") } },
      "mixed/skills": { files: { "skills/a-one/SKILL.md": skillMd("a-one", "license: Apache-2.0\n"), "skills/b-two/SKILL.md": skillMd("b-two", ""), "skills/b-two/LICENSE.txt": GPL, LICENSE: MIT } },
    });
    expect(reasons(result).sort()).toEqual([
      "gpl/skills/skills/brew-tea: license",
      "mixed/skills/skills/a-one: license",
      "mixed/skills/skills/b-two: license",
      "none/skills/skills/brew-tea: license",
    ]);
    expect(result.imported).toEqual([]);
  });

  it("discards with reason duplicate_content: same digest as a catalog skill or one imported in this run", async () => {
    const first = await plan({ "acme/skills": { files: tea } });
    writePlan(first.root, first.result);
    // Same bytes under another owner: the folder name differs, the content digest does not.
    const { result } = await plan({ "copy/skills": { files: tea }, "copy2/skills": { files: tea } }, { root: first.root });
    expect(reasons(result)).toEqual(["copy/skills/skills/brew-tea: duplicate_content", "copy2/skills/skills/brew-tea: duplicate_content"]);
    const fresh = await plan({ "copy/skills": { files: tea }, "copy2/skills": { files: tea } });
    expect(fresh.result.imported.map((s) => s.dir)).toEqual(["skills/imported/copy/brew-tea"]);
    expect(reasons(fresh.result)).toEqual(["copy2/skills/skills/brew-tea: duplicate_content"]);
  });

  it("discards with reason name_taken: a name used in skills/, meta-skill/ or earlier in the run", async () => {
    const { result } = await plan({
      "acme/skills": { files: { "skills/fry-an-egg/SKILL.md": skillMd("fry-an-egg", "license: MIT\nmetadata:\n  v: '2'\n"), LICENSE: MIT } },
      "beta/skills": { stars: 1, files: { "skills/x/SKILL.md": skillMd("brew-tea"), LICENSE: MIT } },
      "gamma/skills": { files: { "skills/y/SKILL.md": skillMd("brew-tea", "license: MIT\ncompatibility: other\n"), LICENSE: MIT } },
    });
    expect(reasons(result)).toEqual(["acme/skills/skills/fry-an-egg: name_taken", "gamma/skills/skills/y: name_taken"]);
    expect(result.imported.map((s) => s.dir)).toEqual(["skills/imported/beta/brew-tea"]);
  });

  it("discards with reason embodied: human review required", async () => {
    const { result } = await plan({
      "acme/skills": {
        files: {
          "skills/a-one/SKILL.md": skillMd("a-one"),
          "skills/a-one/references/embodied.md": "# x",
          "skills/b-two/SKILL.md": skillMd("b-two", "license: MIT\nmetadata:\n  io.pluganything/embodiment: manipulator\n"),
          LICENSE: MIT,
        },
      },
    });
    expect(reasons(result)).toEqual(["acme/skills/skills/a-one: embodied", "acme/skills/skills/b-two: embodied"]);
  });

  it("discards with reason invalid: validateBundle, symlinks, limits, tampered bytes — before writing anything", async () => {
    const many = Object.fromEntries(Array.from({ length: 512 }, (_, i) => [`skills/many/r/f${i}.md`, "x"]));
    const { result, fetchFn } = await plan({
      "acme/skills": {
        files: {
          "skills/bad-yaml/SKILL.md": "---\nname: [\n---\n",
          "skills/Bad_Name/SKILL.md": skillMd("Bad_Name"),
          "skills/linked/SKILL.md": skillMd("linked"),
          "skills/many/SKILL.md": skillMd("many"),
          ...many,
          "skills/tampered/SKILL.md": skillMd("tampered"),
          LICENSE: MIT,
        },
        symlinks: ["skills/linked/references/secret"],
        tamper: ["skills/tampered/SKILL.md"],
      },
    });
    expect(reasons(result)).toEqual([
      "acme/skills/skills/Bad_Name: invalid",
      "acme/skills/skills/bad-yaml: invalid",
      "acme/skills/skills/linked: invalid",
      "acme/skills/skills/many: invalid",
      "acme/skills/skills/tampered: invalid",
    ]);
    expect(result.discards.find((d) => d.path === "skills/linked")!.detail).toMatch(/symlink/);
    expect(result.discards.find((d) => d.path === "skills/many")!.detail).toMatch(/512/);
    // Limits are checked on the tree: the 512 reference files are never downloaded.
    expect(fetchFn.mock.calls.some(([u]) => String(u).includes("/many/r/"))).toBe(false);
  });

  it("runs the PR checks on the skill as it will land: injected license, LICENSE and PROVENANCE.json, folder named after the skill", async () => {
    const seen: Checked[] = [];
    await plan({ "acme/skills": { files: tea } }, { precheck: passAll(seen) });
    expect(seen.map((c) => c.name)).toEqual(["brew-tea"]);
    const byPath = new Map(seen[0]!.files.map((f) => [f.path, new TextDecoder().decode(f.bytes)]));
    expect([...byPath.keys()].sort()).toEqual(["LICENSE", "PROVENANCE.json", "SKILL.md", "references/steps.md"]);
    expect(byPath.get("SKILL.md")).toBe(skillMd("brew-tea", "license: MIT\n"));
  });

  it.each([
    ["invalid_frontmatter", "unexpected fields: triggers"],
    ["scan", "MDBLOCK_PYTHON_SUBPROCESS"],
  ] as const)("discards with reason %s, reported in the summary, and keeps the name free", async (reason, detail) => {
    const precheck: Precheck = (name) => (name === "brew-tea" ? { reason, detail } : null);
    const { result } = await plan(
      { "acme/skills": { stars: 9, files: tea }, "beta/skills": { files: { "skills/other/SKILL.md": skillMd("brew-tea", "license: MIT\ncompatibility: x\n"), LICENSE: MIT } } },
      { precheck: (name, files) => (new TextDecoder().decode(files.find((f) => f.path === "SKILL.md")!.bytes).includes("compatibility") ? null : precheck(name, files)) },
    );
    expect(result.discards).toEqual([{ repo: "acme/skills", path: "skills/brew-tea", reason, detail }]);
    // A discarded candidate does not take the name or the digest: the next source's brew-tea is imported.
    expect(result.imported.map((s) => s.dir)).toEqual(["skills/imported/beta/brew-tea"]);
    expect(summary(result)).toContain(`| ${reason} | 1 |`);
    expect(summary(result)).toContain(`${reason} — \`${detail}\``);
  });

  it("does not run the PR checks on a candidate already discarded or skipped", async () => {
    const seen: Checked[] = [];
    await plan({ "gpl/skills": { files: { ...tea, LICENSE: GPL } } }, { precheck: passAll(seen) });
    expect(seen).toEqual([]);
  });

  it("only reads skills below the source's subdirectory", async () => {
    const { result } = await plan({ "acme/skills": { files: { ...tea, "other/x-y/SKILL.md": skillMd("x-y"), "SKILL.md": skillMd("root") } } });
    expect(result.imported.map((s) => s.dir)).toEqual(["skills/imported/acme/brew-tea"]);
    expect(result.candidates).toBe(1);
  });

  it("is idempotent: skips skills already in the catalog or in an open import PR", async () => {
    const first = await plan({ "acme/skills": { files: tea } });
    writePlan(first.root, first.result);
    const again = await plan({ "acme/skills": { files: tea } }, { root: first.root });
    expect(again.result.imported).toEqual([]);
    expect(again.result.skipped).toEqual(["imported/acme/brew-tea"]);

    const open = await plan({ "acme/skills": { files: tea } }, { openPrs: [{ login: IMPORTER_LOGIN, files: ["skills/imported/acme/brew-tea/SKILL.md"] }] });
    expect(open.result.imported).toEqual([]);
    expect(open.result.skipped).toEqual(["imported/acme/brew-tea"]);
    // A human's open PR does not hold the folder.
    const human = await plan({ "acme/skills": { files: tea } }, { openPrs: [{ login: "octocat", files: ["skills/imported/acme/brew-tea/SKILL.md"] }] });
    expect(human.result.imported).toHaveLength(1);
  });

  it("imports at most `max` skills, from the best-ranked source first", async () => {
    const five = (prefix: string) => Object.fromEntries([...Array(5).keys()].map((i) => [`skills/${prefix}-${i}/SKILL.md`, skillMd(`${prefix}-${i}`)]));
    const { result } = await plan({ "low/skills": { stars: 1, files: { ...five("low"), LICENSE: MIT } }, "high/skills": { stars: 50, files: { ...five("high"), LICENSE: MIT } } }, { max: 7 });
    expect(result.imported.map((s) => s.id)).toEqual([...[0, 1, 2, 3, 4].map((i) => `imported/high/high-${i}`), "imported/low/low-0", "imported/low/low-1"]);
    expect(result.deferred).toBe(3);
  });

  it("works with an empty source list", async () => {
    const root = repoRoot();
    const gh = github(fakeGithub({}), { self: "self/repo" });
    const result = await planImport({ sources: [], gh, catalog: await readCatalog(root, gh), now: NOW, precheck: passAll() });
    expect(result).toMatchObject({ sources: 0, candidates: 0, imported: [], batches: [] });
    expect(summary(result)).toMatch(/No sources in pipeline\/import\/sources\.json/);
  });

  it("summary reports candidates, discards by reason, PR batches and the estimated cost against the cap", async () => {
    const { result } = await plan({ "acme/skills": { files: tea }, "gpl/skills": { files: { ...tea, LICENSE: GPL } } });
    const text = summary(result);
    expect(text).toMatch(/Candidates found: 2/);
    expect(text).toMatch(/license \| 1/);
    expect(text).toMatch(/PR 1: 1 skill/);
    expect(text).toMatch(/Estimated scan \+ test cost: \$\d+\.\d{2} .*\$20/);
  });

  it("summary and PR body keep source-derived text on one line, inside a code span", async () => {
    const evil = "skills/x\n::warning::pwn `rm`";
    const { result } = await plan({ "acme/skills": { files: { [`${evil}/SKILL.md`]: "no frontmatter", "skills/brew-tea/SKILL.md": skillMd("brew-tea"), LICENSE: MIT } } });
    expect(result.discards).toHaveLength(1);
    const lines = `${summary(result)}${prBody(result, 0)}`.split("\n");
    expect(lines.some((l) => l.startsWith("::"))).toBe(false);
    expect(summary(result)).toContain("`acme/skills/skills/x ::warning::pwn 'rm'`");
  });
});

describe("writePlan", () => {
  it("refuses to overwrite an existing folder", async () => {
    const tea = { "skills/brew-tea/SKILL.md": skillMd("brew-tea"), LICENSE: MIT };
    const { root, result } = await plan({ "acme/skills": { files: tea } });
    cpSync(join(root, "skills/cooking/fry-an-egg"), join(root, "skills/imported/acme/brew-tea"), { recursive: true });
    expect(() => writePlan(root, result)).toThrow(/already exists/);
  });
});

describe("import.yml", () => {
  const yml = readFileSync(join(import.meta.dirname, "../../.github/workflows/import.yml"), "utf8");

  it("checks the App slug against IMPORTER_LOGIN, the only bot login PROVENANCE.json accepts", () => {
    expect(`${/APP_SLUG" != "([a-z0-9-]+)"/.exec(yml)![1]}[bot]`).toBe(IMPORTER_LOGIN);
  });

  it("never uses pull_request_target and never pushes to main", () => {
    expect(yml).not.toMatch(/pull_request_target/);
    expect(yml).not.toMatch(/git [^\n]*push[^\n]*\bmain\b/);
    expect(yml).toMatch(/push -q origin "\$branch"/);
  });
});
