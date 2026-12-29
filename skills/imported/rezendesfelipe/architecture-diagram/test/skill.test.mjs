// Packaging of the skill: the line budget of SKILL.md, the files it links, the example prompts file. Written before the implementation.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { SKILL, readText } from "./helpers.mjs";

const md = () => readText(join(SKILL, "SKILL.md"));
const fm = (t) => Object.fromEntries([...t.split("\n---")[0].matchAll(/^([a-z-]+): (.*)$/gm)].map((m) => [m[1], m[2]]));

test("SKILL.md exists, has at most 70 lines, and its name is the folder name", () => {
  assert.ok(existsSync(join(SKILL, "SKILL.md")));
  const t = md();
  assert.ok(t.split("\n").length <= 71, `${t.split("\n").length} lines (the limit is 70, plus the final newline)`);
  const f = fm(t);
  assert.equal(f.name, "architecture-diagram");
  assert.ok(f.description.length > 40 && f.description.length <= 1024);
  assert.match(f.description, /\bUse when\b/);
});

test("every file SKILL.md links under references/ exists, and references/prompts.md is linked exactly once", () => {
  const t = md();
  for (const m of t.matchAll(/references\/[A-Za-z0-9._-]+\.md/g)) assert.ok(existsSync(join(SKILL, m[0])), m[0]);
  assert.equal(t.split("references/prompts.md").length - 1, 1);
  for (const f of ["topology-format.md", "design-system.md", "prompts.md"]) assert.ok(t.includes(`references/${f}`), `SKILL.md links ${f}`);
});

test("SKILL.md says what the model may and may not do: no coordinates, no secrets, edits need --force with the user's OK", () => {
  const t = md().toLowerCase();
  assert.match(t, /coordinate/);
  assert.match(t, /--force/);
  assert.match(t, /secret|segredo/);
  assert.match(t, /check/);
});

test("the example prompts of the skill: a positive example, an anti-example (coordinates or a client secret), pt-BR twins", () => {
  const p = readText(join(SKILL, "references", "prompts.md"));
  assert.match(p, /^## Beginner/m);
  assert.match(p, /^## What not to ask/m);
  assert.match(p, /```text pt-BR/);
  assert.match(p, /coordinates|coordenadas/i);
  assert.match(p, /secret|segredo/i);
});

test("the engine has no dependency and is plain Node (no package.json dependencies)", () => {
  const pkg = JSON.parse(readFileSync(join(SKILL, "package.json"), "utf8"));
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
});
