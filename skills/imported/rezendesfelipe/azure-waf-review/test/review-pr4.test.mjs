// Small changes that come with PR 4 (task 1.24 and the places that said "the guard is a later pull request"). Written before the implementation (red first).
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ENGINE, hasAssess, readText, repoRoot, run } from "./helpers.mjs";
import { assessFlow, collectAll, completeFixture, hasDiagram } from "./ptbr-helpers.mjs";

const skip = (!hasAssess() && "the assessment-report plugin is not in this checkout") || (!hasDiagram() && "architecture-diagram is not in this checkout");

test("task 1.24: a refused Critical offers reverify or keeping the finding Critical with the limit declared, and never lowering impact or likelihood to pass the gate", { skip }, () => {
  const c = collectAll({ fixtures: completeFixture() });
  assessFlow({ runDir: c.runDir, cwd: c.cwd, severity: { "SE-STG-001": { impact: "severe", likelihood: "almost-certain" } } });
  const r = run(["cap-check", "--run", c.id], { cwd: c.cwd, env: c.env });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /waf\.mjs reverify --check SE-STG-001/);
  assert.doesNotMatch(r.out, /lower impact|lowering|likelihood with an honest/i);
  assert.match(r.out, /keep the finding Critical|declare the limit/i);
  const render = run(["render", "--run", c.id], { cwd: c.cwd, env: c.env });
  assert.equal(render.code, 1);
  assert.doesNotMatch(render.out, /lower impact|lowering/i);
});

test("the skill text no longer says the guard is a later pull request: it names the guard of the agent as the control that closes the vectors the engine only makes tamper-evident", () => {
  for (const f of ["SKILL.md", join("references", "procedure.md"), join("references", "manual-test.md"), join("references", "prompts.md")]) {
    const t = readText(join(ENGINE, f));
    assert.doesNotMatch(t, /later pull request of this change|a later pull request|needs the agent, a later pull request|comes with the agent, in a later pull request/i, f);
  }
  const s = readText(join(ENGINE, "SKILL.md"));
  assert.match(s, /guard/i);
  assert.match(s, /consent\.json|collected\//);
});

test("the design text offers reverify or an honest limit, not lowering a rating (task 1.24 asks the design to be aligned)", () => {
  const root = repoRoot();
  if (!root) return;
  const f = join(root, "openspec", "changes", "add-azure-waf-review-agent", "design.md");
  if (!existsSync(f)) return;
  assert.doesNotMatch(readText(f), /by honestly lowering impact or likelihood/);
});

test("context budget: the agent declares one (the agent file plus the SKILL.md of the three skills it pre-loads)", () => {
  const root = repoRoot();
  if (!root) return;
  const b = JSON.parse(readText(join(root, "docs", "aep", "context-budgets.json")));
  assert.ok(b.capabilities["agent:azure-waf-reviewer"]?.budget > 0, "agent:azure-waf-reviewer");
});
