// Second independent review of PR 2+3, the waf.mjs side: with collected/ gone the seal gates must not be a no-op. Written before the fixes.
import assert from "node:assert/strict";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { run } from "./helpers.mjs";
import { collectAll, completeFixture } from "./ptbr-helpers.mjs";

test("with collected/ removed, coverage, questionnaire and map fail closed (exit 1) and remove every old output, map.json included", () => {
  const c = collectAll({ fixtures: completeFixture() });
  rmSync(join(c.runDir, "collected"), { recursive: true, force: true });
  for (const [args, outputs] of [[["coverage", "--run", "r1", "--lang", "pt-BR"], ["coverage.md", "coverage.json"]], [["questionnaire", "--run", "r1"], ["questionnaire.json"]], [["map", "--run", "r1"], ["map.json"]]]) {
    const r = run(args, { cwd: c.cwd });
    assert.equal(r.code, 1, `${args[0]}: ${r.out}`);
    assert.match(r.out, /manifest|collect/);
    for (const f of outputs) assert.ok(!existsSync(join(c.runDir, f)), `${args[0]} left ${f}`);
  }
});

test("with collected/ removed, status --json says sealChecked false with a failure count and exits 1", () => {
  const c = collectAll({ fixtures: completeFixture() });
  rmSync(join(c.runDir, "collected"), { recursive: true, force: true });
  const r = run(["status", "--run", "r1", "--json"], { cwd: c.cwd });
  assert.equal(r.code, 1, r.out);
  const j = JSON.parse(r.stdout);
  assert.equal(j.sealChecked, false);
  assert.ok(j.sealFailures >= 1);
  assert.match(j.sealNote, /manifest|collect/);
  const text = run(["status", "--run", "r1"], { cwd: c.cwd });
  assert.equal(text.code, 1);
});

test("a manifest that was deleted while the parts stay is refused the same way", () => {
  const c = collectAll({ fixtures: completeFixture() });
  rmSync(join(c.runDir, "collected", "manifest.json"));
  for (const args of [["coverage", "--run", "r1"], ["questionnaire", "--run", "r1"], ["map", "--run", "r1"]]) assert.equal(run(args, { cwd: c.cwd }).code, 1, args[0]);
});
