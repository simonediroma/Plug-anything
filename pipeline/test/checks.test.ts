import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { checkSkill, detectLicense, skillIdOf } from "../checks";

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
    expect(await checkSkill("meta-skill/create-a-skill", { fetch: noFetch })).toEqual([]); // run from the repo root, as in CI
  });
});
