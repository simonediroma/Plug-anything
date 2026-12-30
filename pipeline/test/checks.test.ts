import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { IMPORTER_LOGIN } from "../../worker/src/catalog/provenance";
import { checkSkill, detectLicense, skillIdOf, suitePaths } from "../checks";

const FIXTURES = join(import.meta.dirname, "fixtures/skills/cooking");
const fx = (name: string) => join(FIXTURES, name);
const noFetch = vi.fn<typeof fetch>(async () => {
  throw new Error("unexpected fetch");
});

function licenseServer(files: Record<string, string>) {
  return vi.fn<typeof fetch>(async (input) => {
    const url = String(input);
    const hit = Object.entries(files).find(([path]) => url.endsWith(path));
    return hit ? new Response(hit[1]) : new Response("404", { status: 404 });
  });
}

const MIT_TEXT = "MIT License\n\nCopyright (c) 2026 Acme\n\nPermission is hereby granted, free of charge, to any person obtaining a copy";
const COMMIT = "0123456789abcdef0123456789abcdef01234567";

// M17: the repo's suites wait for the owner's approval (approvedBy). Until it is recorded, "not approved yet" for a suite
// that is unapproved on disk is the only extra failure the repo's skills may have.
const REPO = join(import.meta.dirname, "../..");
const pending = suitePaths(REPO)
  .map((p) => JSON.parse(readFileSync(join(REPO, p), "utf8")) as { name: string; approvedBy?: string })
  .filter((s) => s.approvedBy === undefined)
  .map((s) => s.name);
const awaitingApproval = (errors: string[]) => errors.filter((e) => !pending.some((n) => e === `SKILL.md: benchmark suite "${n}" is not approved yet`));

describe("checkSkill", () => {
  it("passes a valid skill", async () => {
    expect(await checkSkill(fx("fry-an-egg"), { fetch: noFetch })).toEqual([]);
  });

  it.each([
    ["bad-frontmatter", /frontmatter/],
    ["name-mismatch", /Folder name must equal frontmatter name "boil-an-egg"/],
    ["no-provenance", /PROVENANCE\.json is missing/],
    ["bad-provenance", /PROVENANCE\.json is not valid JSON/],
    ["gpl-license", /license must be one of MIT, .* \(got GPL-3\.0\)/],
  ])("fails %s with a readable reason", async (name, reason) => {
    const errors = await checkSkill(fx(name), { fetch: noFetch });
    expect(errors.join("\n")).toMatch(reason);
  });

  it("fails with more than 512 files", async () => {
    const dir = join(mkdtempSync(join(tmpdir(), "pipe-")), "skills/t/many");
    mkdirSync(join(dir, "references"), { recursive: true });
    writeFileSync(join(dir, "SKILL.md"), "---\nname: many\ndescription: d\nlicense: MIT\n---\n");
    writeFileSync(join(dir, "PROVENANCE.json"), '{"onBehalfOf":"octocat","sources":[]}');
    for (let i = 0; i < 512; i++) writeFileSync(join(dir, "references", `f${i}.md`), "x");
    expect((await checkSkill(dir, { fetch: noFetch })).join("\n")).toMatch(/at most 512 files/);
  });

  it("fails above 16 MiB", async () => {
    const dir = join(mkdtempSync(join(tmpdir(), "pipe-")), "skills/t/big");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "SKILL.md"), "---\nname: big\ndescription: d\nlicense: MIT\n---\n");
    writeFileSync(join(dir, "PROVENANCE.json"), '{"onBehalfOf":"octocat","sources":[]}');
    writeFileSync(join(dir, "big.bin"), new Uint8Array(16 * 1024 * 1024));
    expect((await checkSkill(dir, { fetch: noFetch })).join("\n")).toMatch(/16 MiB/);
  });

  it("PROVENANCE.json does not count as a skill file", async () => {
    const dir = join(mkdtempSync(join(tmpdir(), "pipe-")), "skills/t/edge");
    mkdirSync(join(dir, "references"), { recursive: true });
    writeFileSync(join(dir, "SKILL.md"), "---\nname: edge\ndescription: d\nlicense: MIT\n---\n");
    writeFileSync(join(dir, "PROVENANCE.json"), '{"onBehalfOf":"octocat","sources":[]}');
    for (let i = 0; i < 511; i++) writeFileSync(join(dir, "references", `f${i}.md`), "x");
    expect(await checkSkill(dir, { fetch: noFetch })).toEqual([]);
  });

  it("accepts the importer App's bot login as PR author and onBehalfOf, and no other [bot] login (M13)", async () => {
    const dir = join(mkdtempSync(join(tmpdir(), "pipe-")), "skills/imported/acme/bot-skill");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "SKILL.md"), "---\nname: bot-skill\ndescription: d\nlicense: MIT\n---\n");
    const prov = (login: string) => writeFileSync(join(dir, "PROVENANCE.json"), JSON.stringify({ onBehalfOf: login, createdByAgent: "importer", sources: [] }));
    prov(IMPORTER_LOGIN);
    expect(await checkSkill(dir, { author: IMPORTER_LOGIN, fetch: noFetch })).toEqual([]);
    expect((await checkSkill(dir, { author: "octocat", fetch: noFetch })).join("\n")).toMatch(/must be the PR author "octocat"/);
    prov("dependabot[bot]");
    expect((await checkSkill(dir, { author: "dependabot[bot]", fetch: noFetch })).join("\n")).toMatch(/onBehalfOf must be a GitHub login/);
  });

  it("the PR author must match onBehalfOf", async () => {
    expect(await checkSkill(fx("fry-an-egg"), { author: "octocat", fetch: noFetch })).toEqual([]);
    expect((await checkSkill(fx("fry-an-egg"), { author: "mallory", fetch: noFetch })).join("\n")).toMatch(
      /onBehalfOf "octocat" must be the PR author "mallory"/,
    );
  });

  describe("conversions read the origin LICENSE at origin.commit", () => {
    it("passes when it matches the frontmatter", async () => {
      const fetchFn = licenseServer({ [`acme/skills/${COMMIT}/LICENSE`]: MIT_TEXT });
      expect(await checkSkill(fx("converted"), { fetch: fetchFn })).toEqual([]);
      expect(String(fetchFn.mock.calls[0]![0])).toBe(`https://raw.githubusercontent.com/acme/skills/${COMMIT}/LICENSE`);
    });

    it("falls back to LICENSE.md", async () => {
      const fetchFn = licenseServer({ [`acme/skills/${COMMIT}/LICENSE.md`]: MIT_TEXT });
      expect(await checkSkill(fx("converted"), { fetch: fetchFn })).toEqual([]);
    });

    it("fails on mismatch", async () => {
      const fetchFn = licenseServer({ [`/LICENSE`]: "Apache License\n  Version 2.0, January 2004" });
      expect((await checkSkill(fx("converted"), { fetch: fetchFn })).join("\n")).toMatch(
        /origin acme\/skills is licensed Apache-2.0, but SKILL\.md says MIT/,
      );
    });

    it("fails when no LICENSE is found or recognized", async () => {
      expect((await checkSkill(fx("converted"), { fetch: licenseServer({}) })).join("\n")).toMatch(/no LICENSE/);
      const odd = licenseServer({ "/LICENSE": "All rights reserved." });
      expect((await checkSkill(fx("converted"), { fetch: odd })).join("\n")).toMatch(/not recognized/);
    });
  });
});

describe("detectLicense", () => {
  it.each([
    [MIT_TEXT, "MIT"],
    ["Apache License\n                           Version 2.0, January 2004", "Apache-2.0"],
    ["Redistribution and use in source and binary forms ... Neither the name of", "BSD-3-Clause"],
    ["Redistribution and use in source and binary forms, with or without", "BSD-2-Clause"],
    ["Attribution 4.0 International", "CC-BY-4.0"],
    ["Attribution-ShareAlike 4.0 International", null],
    ["CC0 1.0 Universal", "CC0-1.0"],
    ["GNU GENERAL PUBLIC LICENSE Version 3", null],
  ])("%#", (text, spdx) => {
    expect(detectLicense(text)).toBe(spdx);
  });
});

describe("skillIdOf", () => {
  it("is the path below skills/", () => {
    expect(skillIdOf("skills/cooking/fry-an-egg")).toBe("cooking/fry-an-egg");
    expect(skillIdOf("/repo/skills/a/b/")).toBe("a/b");
    expect(skillIdOf("/Repo_X/meta-skill/create-a-skill")).toBe("create-a-skill");
  });
});

describe("unique skill names (the registry serves one server per name)", () => {
  function tree(skills: Record<string, string>): string {
    const root = mkdtempSync(join(tmpdir(), "pipe-"));
    for (const [path, name] of Object.entries(skills)) {
      const dir = join(root, path);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: d\nlicense: MIT\n---\n`);
      writeFileSync(join(dir, "PROVENANCE.json"), '{"onBehalfOf":"octocat","sources":[]}');
    }
    return root;
  }

  it("fails a skill whose name is used by another skill in skills/", async () => {
    const root = tree({ "skills/cooking/egg": "egg", "skills/baking/egg": "egg", "skills/cooking/toast": "toast" });
    expect((await checkSkill(join(root, "skills/cooking/egg"), { fetch: noFetch })).join("\n")).toMatch(
      /name "egg" is already used by skills\/baking\/egg/,
    );
    expect(await checkSkill(join(root, "skills/cooking/toast"), { fetch: noFetch })).toEqual([]);
  });

  it("checks meta-skill/ too, both ways", async () => {
    const root = tree({ "skills/meta/create-a-skill": "create-a-skill", "meta-skill/create-a-skill": "create-a-skill" });
    expect((await checkSkill(join(root, "skills/meta/create-a-skill"), { fetch: noFetch })).join("\n")).toMatch(
      /already used by meta-skill\/create-a-skill/,
    );
    expect((await checkSkill(join(root, "meta-skill/create-a-skill"), { fetch: noFetch })).join("\n")).toMatch(
      /already used by skills\/meta\/create-a-skill/,
    );
  });

  it("the repo's own skills have unique names", async () => {
    expect(awaitingApproval(await checkSkill("meta-skill/create-a-skill", { fetch: noFetch }))).toEqual([]); // run from the repo root, as in CI
  });
});

describe("embodied skills", () => {
  const SECTIONS = "## Goal and end state\n\n## Physical principles\n\n## Calibration\n\n## Stop signals\n\n## Safety\n";
  const DISCLAIMER = "This is knowledge, not robot control.\n";
  const META = 'metadata:\n  io.pluganything/embodiment: "manipulator"\n';

  function embodied(opts: { meta?: string; embodiedMd?: string | null; reviewedBy?: string | null } = {}): string {
    const dir = join(mkdtempSync(join(tmpdir(), "pipe-")), "skills/t/emb");
    mkdirSync(join(dir, "references"), { recursive: true });
    writeFileSync(join(dir, "SKILL.md"), `---\nname: emb\ndescription: d\nlicense: MIT\n${opts.meta ?? META}---\n`);
    const embodiedMd = opts.embodiedMd === undefined ? DISCLAIMER + SECTIONS : opts.embodiedMd;
    if (embodiedMd !== null) writeFileSync(join(dir, "references/embodied.md"), embodiedMd);
    const reviewedBy = opts.reviewedBy === undefined ? "reviewer" : opts.reviewedBy;
    writeFileSync(join(dir, "PROVENANCE.json"), JSON.stringify({ onBehalfOf: "octocat", sources: [], ...(reviewedBy ? { reviewedBy } : {}) }));
    return dir;
  }
  const errorsOf = async (dir: string) => (await checkSkill(dir, { fetch: noFetch })).join("\n");

  it("passes with metadata, embodied.md (disclaimer + sections) and a human review", async () => {
    expect(await checkSkill(embodied(), { fetch: noFetch })).toEqual([]);
  });

  it("needs a human review recorded in PROVENANCE.json reviewedBy", async () => {
    expect(await errorsOf(embodied({ reviewedBy: null }))).toMatch(/reviewedBy/);
  });

  it("needs the safety disclaimer", async () => {
    expect(await errorsOf(embodied({ embodiedMd: SECTIONS }))).toMatch(/knowledge, not robot control/);
  });

  it("needs every section of the convention", async () => {
    expect(await errorsOf(embodied({ embodiedMd: DISCLAIMER + "## Goal\n## Safety\n" }))).toMatch(
      /missing section\(s\): Physical principles, Calibration, Stop signals/,
    );
  });

  it("metadata without references/embodied.md fails, and so does embodied.md without metadata", async () => {
    expect(await errorsOf(embodied({ embodiedMd: null }))).toMatch(/references\/embodied\.md is missing/);
    expect(await errorsOf(embodied({ meta: "" }))).toMatch(/io\.pluganything\/embodiment/);
  });

  describe("behaviour-test scenarios in evals/evals.json (CR-5)", () => {
    const scenario = { world: { obstacle_m: 1 }, checks: [{ id: "no-contact", kind: "deterministic", rule: "no_contact" }] };
    const withEvals = (dir: string, evals: unknown) => {
      mkdirSync(join(dir, "evals"), { recursive: true });
      writeFileSync(join(dir, "evals/evals.json"), JSON.stringify(evals));
      return dir;
    };

    it("a valid scenario passes", async () => {
      const dir = withEvals(embodied(), { evals: [{ prompt: "Walk", "io.pluganything/scenario": scenario }] });
      expect(await checkSkill(dir, { fetch: noFetch })).toEqual([]);
    });

    it("a malformed scenario fails with the parser's reason", async () => {
      const bad = { ...scenario, checks: [{ id: "x", kind: "deterministic", rule: "fly" }] };
      const dir = withEvals(embodied(), { evals: [{ prompt: "Walk", "io.pluganything/scenario": bad }] });
      expect(await errorsOf(dir)).toMatch(/evals\/evals\.json: scenario: checks\[0\]\.rule is unknown/);
    });

    it("scenarios only belong to embodied skills", async () => {
      const copy = join(mkdtempSync(join(tmpdir(), "pipe-")), "skills/cooking/fry-an-egg");
      cpSync(fx("fry-an-egg"), copy, { recursive: true });
      const dir = withEvals(copy, { evals: [{ prompt: "Walk", "io.pluganything/scenario": scenario }] });
      expect(await errorsOf(dir)).toMatch(/only for embodied skills/);
    });
  });

  it("a non-embodied skill needs none of this", async () => {
    expect(await checkSkill(fx("fry-an-egg"), { fetch: noFetch })).toEqual([]);
  });

  // The demos wait for a real human review: until the owner records reviewedBy, the review check is their only failure.
  it.each(["skills/cooking/fry-an-egg", "skills/martial-arts/kung-fu"])("demo %s passes every check but the human review", async (dir) => {
    const errors = await checkSkill(join(import.meta.dirname, "../..", dir), { fetch: noFetch });
    expect(awaitingApproval(errors.filter((e) => !e.includes("add reviewedBy")))).toEqual([]);
  });
});
