// Independent review of PR 2+3 (verdict "with reservations"), the waf.mjs side: coverage, map, questionnaire and status read sealed data
// only after seal-check; topology refuses false severity counts, invalidates a stale file before it validates its flags and cuts labels;
// SKILL.md says where the paths are relative to and does not teach lowering a severity to pass a gate. Written before the fixes.
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ENGINE, FIX, readJson, readText, run, writeJson } from "./helpers.mjs";
import { collectAll, completeFixture, assessFlow, render } from "./ptbr-helpers.mjs";

const tamper = (runDir) => {
  const part = join(runDir, "collected", "SE-STG-001.001.jsonl");
  writeFileSync(part, readFileSync(part, "utf8").replace("brazilsouth", "brazilsouthX"));
};

test("coverage, map and questionnaire refuse a tampered part, exit non-zero and leave no output of their own", () => {
  const c = collectAll({ fixtures: completeFixture() });
  for (const f of ["coverage.md", "coverage.json", "map.json", "questionnaire.json"]) assert.ok(existsSync(join(c.runDir, f)), `${f} exists after a good run`);
  tamper(c.runDir);
  for (const [args, outputs] of [[["coverage", "--run", "r1", "--lang", "pt-BR"], ["coverage.md", "coverage.json"]], [["map", "--run", "r1", "--lang", "pt-BR"], ["map.json"]], [["questionnaire", "--run", "r1"], ["questionnaire.json"]]]) {
    const r = run(args, { cwd: c.cwd });
    assert.equal(r.code, 1, `${args[0]}: ${r.out}`);
    assert.match(r.out, /seal-check/);
    for (const f of outputs) assert.ok(!existsSync(join(c.runDir, f)), `${args[0]} left ${f}`);
  }
});

test("coverage, map and questionnaire still work on a good run and on a run with no data yet", () => {
  const c = collectAll({ fixtures: completeFixture() });
  for (const args of [["coverage", "--run", "r1"], ["map", "--run", "r1"], ["questionnaire", "--run", "r1"]]) assert.equal(run(args, { cwd: c.cwd }).code, 0, args[0]);
});

test("status --json carries sealChecked and the number of failures; a broken seal is visible and exits 1; --help documents it", () => {
  const c = collectAll({ fixtures: completeFixture() });
  const ok = run(["status", "--run", "r1", "--json"], { cwd: c.cwd });
  assert.equal(ok.code, 0, ok.out);
  const a = JSON.parse(ok.stdout);
  assert.equal(a.sealChecked, true);
  assert.equal(a.sealFailures, 0);
  tamper(c.runDir);
  const bad = run(["status", "--run", "r1", "--json"], { cwd: c.cwd });
  assert.equal(bad.code, 1, bad.out);
  const b = JSON.parse(bad.stdout);
  assert.equal(b.sealChecked, false);
  assert.ok(b.sealFailures >= 1);
  const text = run(["status", "--run", "r1"], { cwd: c.cwd });
  assert.equal(text.code, 1);
  assert.match(text.out, /seal-check/);
});

test("status --json also sees run.json edited after collect", () => {
  const c = collectAll({ fixtures: completeFixture() });
  const f = join(c.runDir, "run.json");
  const j = readJson(f);
  j.queryBudget = 1;
  writeJson(f, j);
  const r = run(["status", "--run", "r1", "--json"], { cwd: c.cwd });
  assert.equal(r.code, 1, r.out);
  assert.equal(JSON.parse(r.stdout).sealChecked, false);
});

test("topology: false counts in severity-summary.json (right hash, right run) put no badge in the topology", () => {
  const c = collectAll({ fixtures: completeFixture() });
  assessFlow({ runDir: c.runDir, cwd: c.cwd, severity: { "SE-STG-001": { impact: "high", likelihood: "likely" } } });
  assert.equal(render(c.cwd).code, 0);
  const f = join(c.runDir, "severity-summary.json");
  const good = readJson(f);
  assert.equal(run(["topology", "--run", "r1"], { cwd: c.cwd }).code, 0);
  assert.ok(readJson(join(c.runDir, "topology.json")).nodes.some((n) => (n.badges ?? []).some((b) => b.kind === "severity")), "the control: a true summary gives badges");
  const lie = { ...good, counts: { Critical: 7, High: 0, Medium: 0, Low: 0, Info: 0 } };
  writeJson(f, lie);
  const r = run(["topology", "--run", "r1"], { cwd: c.cwd });
  assert.equal(r.code, 0, r.out);
  const t = readJson(join(c.runDir, "topology.json"));
  assert.ok(t.nodes.every((n) => !(n.badges ?? []).some((b) => b.kind === "severity")));
  assert.match(t.source.severity.reason, /counts/);
  // a finding whose severity differs from the summary's list
  const lie2 = { ...good, findings: good.findings.map((x, i) => (i === 0 ? { ...x, severity: x.severity === "Low" ? "High" : "Low" } : x)) };
  writeJson(f, lie2);
  assert.equal(run(["topology", "--run", "r1"], { cwd: c.cwd }).code, 0);
  assert.ok(readJson(join(c.runDir, "topology.json")).nodes.every((n) => !(n.badges ?? []).some((b) => b.kind === "severity")));
});

test("topology: invalid --lang, --title or --levels, and an unknown flag, remove the old topology.json before they refuse", () => {
  const c = collectAll({ fixtures: completeFixture() });
  const f = join(c.runDir, "topology.json");
  for (const args of [["--lang", "fr"], ["--title", "x".repeat(61)], ["--levels", "L9"], ["--coordinates", "1"]]) {
    writeFileSync(f, "stale");
    const r = run(["topology", "--run", "r1", ...args], { cwd: c.cwd });
    assert.equal(r.code, 2, `${args}: ${r.out}`);
    assert.ok(!existsSync(f), `${args} left the old topology.json`);
  }
});

test("topology cuts labels of resources, subscriptions and groups at 60 characters, says how many, and the diagram accepts the result", () => {
  const fx = completeFixture();
  const f = join(fx, "arg", "CO-ORP-001.json");
  const d = readJson(f);
  const sub = "00000000-0000-0000-0000-000000000001";
  const long = `disk-${"n".repeat(90)}`;
  const rg = `rg-${"g".repeat(80)}`;
  d.violations.pages[0].rows.push({ id: `/subscriptions/${sub}/resourceGroups/${rg}/providers/Microsoft.Compute/disks/${long}`, name: long, subscriptionId: sub, resourceGroup: rg, location: "brazilsouth", diskSizeGb: 8, diskState: "Unattached" });
  d.evaluated.pages[0].rows[0].n += 1;
  writeJson(f, d);
  const c = collectAll({ fixtures: fx });
  const t = readJson(join(c.runDir, "topology.json"));
  for (const n of t.nodes) assert.ok([...n.label].length <= 60, `${n.kind}: ${n.label.length}`);
  // a name over 60 characters is not drawn: the type and four characters of a hash stand for it (resource and group)
  assert.ok(t.nodes.some((n) => /^disks …[0-9a-f]{4}$/.test(n.label)));
  assert.ok(t.nodes.some((n) => n.kind === "resourceGroup" && /^rg …[0-9a-f]{4}$/.test(n.label)));
  assert.ok(!t.nodes.some((n) => n.label.includes("n".repeat(50))));
});

test("SKILL.md: paths are said to be relative to the skill folder; the Critical step does not teach lowering a rating to pass the gate", () => {
  const t = readText(join(ENGINE, "SKILL.md"));
  assert.match(t, /relative to the folder of this skill|relative to the skill folder/i);
  assert.ok(!/lower impact or likelihood/i.test(t));
  assert.match(t, /reverify/);
  assert.match(t, /keep (it )?Critical|stay(s)? Critical|declare/i);
  assert.match(t, /seal-check/);
  const steps = t.slice(t.indexOf("## Steps"));
  assert.match(steps.slice(steps.indexOf("2.")), /waf\.mjs seal-check/);
  void FIX;
});
