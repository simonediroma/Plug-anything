// Task 3.3 and PR 2+3 task 5 of the brief: the whole pipeline over the synthetic tenant, in Brazilian Portuguese:
//   collect --fixtures -> map -> coverage -> topology -> diagram -> assessment.json -> waf.mjs render
// The REAL assess.mjs, the REAL diagram.mjs. No Azure, no network. Written before the implementation (red first).
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { scanString } from "../scripts/lib/secrets.mjs";
import { ENGINE, hasAssess, readJson, readText, repoRoot, run, runAssess, tmp, writeJson } from "./helpers.mjs";
import { assessFlow, collectAll, completeFixture, diagram, hasDiagram, render } from "./ptbr-helpers.mjs";
import { doReverify } from "./prod-helpers.mjs";

const skip = (!hasAssess() && "the assessment-report plugin is not in this checkout") || (!hasDiagram() && "architecture-diagram is not in this checkout");
const GOLDEN = join(ENGINE, "test", "golden", "pipeline");
/** Everything that changes from run to run (a clock, the inventory hash of a manifest with times) is replaced before a golden comparison. */
const normalize = (t) => t.replace(/\r\n?/g, "\n").replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z/g, "<UTC>").replace(/inventory:[0-9a-f]{16}/g, "inventory:<HASH>").replace(/\/tmp\/[^\s)`"]*/g, "<TMP>");
const allFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? allFiles(join(dir, e.name)) : [join(dir, e.name)]));

function pipeline(opts = {}) {
  const c = collectAll({ fixtures: completeFixture(), ...opts });
  const a = assessFlow({ runDir: c.runDir, cwd: c.cwd, ...(opts.flow ?? {}) });
  const r = render(c.cwd);
  return { ...c, ...a, render: r, report: (f) => readText(join(c.runDir, "report", f)) };
}

test("the pipeline produces the pt-BR report with the unreviewed stamp, the coverage, the framework annex and the diagram", { skip }, () => {
  const p = pipeline();
  assert.equal(p.render.code, 0, p.render.out);
  const md = p.report("report.md");
  assert.match(p.report("report.source.md"), /lang: "pt-BR"/);
  assert.match(md, /^# /);
  assert.match(md, /\n\n\| Pilar .*\n\| --- .*\n\| Segurança /);
  assert.match(md, /\]\(annex-findings.md\)/);
  assert.match(md, /não foi revisado por uma pessoa/i);
  assert.match(md, /Azure Well-Architected Framework/);
  assert.match(p.report("annex-frameworks.md"), /azure-waf/);
  assert.match(md, /\| Pilar \|/, "the coverage table is in the executive summary");
  assert.match(md, /Segurança/);
  assert.ok(existsSync(join(p.runDir, "coverage.md")));
  // the diagram, from the same run
  const out = join(p.runDir, "diagram", "architecture.drawio");
  const b = diagram(["build", "--topology", join(p.runDir, "topology.json"), "--out", out, "--lang", "pt-BR"], { cwd: p.cwd });
  assert.equal(b.code, 0, b.out);
  assert.equal(diagram(["check", out], { cwd: p.cwd }).code, 0);
  assert.match(readFileSync(out, "utf8"), /Legenda/);
});

test("golden: report.md and coverage.md of the synthetic tenant, in pt-BR, byte for byte after the volatile tokens are replaced", { skip }, () => {
  const p = pipeline();
  assert.equal(p.render.code, 0, p.render.out);
  const got = { "report.md": normalize(p.report("report.md")), "coverage.md": normalize(readText(join(p.runDir, "coverage.md"))), "annex-frameworks.md": normalize(p.report("annex-frameworks.md")) };
  for (const [name, text] of Object.entries(got)) {
    const f = join(GOLDEN, name);
    if (process.env.UPDATE_GOLDEN === "1") { mkdirSync(GOLDEN, { recursive: true }); writeFileSync(f, text); }
    assert.ok(existsSync(f), `test/golden/pipeline/${name} is committed`);
    assert.equal(text, readText(f), `${name} differs from the golden file (regenerate with UPDATE_GOLDEN=1 after a reviewed change)`);
  }
});

test("the stamp, the unreviewed state and 'no score': the report never says compliant, never gives a number as a maturity score", { skip }, () => {
  const p = pipeline();
  const all = ["report.md", "annex-findings.md", "annex-method.md"].map((f) => p.report(f)).join("\n") + readText(join(p.runDir, "coverage.md"));
  assert.ok(!/\b(compliant|em conformidade|sem problemas|nota \d|score \d|pontuação)/i.test(all));
  assert.match(all, /sem revisão humana|não foi revisado/i);
});

test("not verified is explicit: the report lists what was not verified and why, and the unanswered questions with their text", { skip }, () => {
  const p = pipeline({ fixtures: completeFixture() });
  assert.equal(p.render.code, 0, p.render.out);
  const md = p.report("report.md");
  assert.match(md, /Fora do escopo/);
  assert.match(md, /Não verificado: OE-DIAG-001/);
  assert.match(md, /Não verificado: CO-RSV-001/);
  assert.match(md, /sem API/);
  assert.match(md, /Decisões necessárias do cliente/);
  assert.match(md, /Os objetivos de tempo e ponto de recuperação/, "the question of RE-Q-001 is in the report");
  const cov = readText(join(p.runDir, "coverage.md"));
  assert.match(cov, /Itens não verificados/);
  assert.match(cov, /OE-DIAG-001/);
});

test("with the scope incomplete (the invisible subscription) the report says so and no clean result counts as a pass", { skip }, () => {
  const c = collectAll({});
  const a = assessFlow({ runDir: c.runDir, cwd: c.cwd });
  const r = render(c.cwd);
  assert.equal(r.code, 0, r.out);
  const out = readText(join(c.runDir, "report", "report.md")) + readText(join(c.runDir, "coverage.md"));
  assert.match(out, /escopo incompleto/i);
  assert.ok(a.assessment.findings.every((f) => !/passou|\bpass\b/i.test(f.statement.split(".")[0])));
  const cov = readJson(join(c.runDir, "coverage.json"));
  assert.ok(cov.notVerified.some((x) => x.reason === "scope-incomplete"));
});

test("redaction through the whole pipeline: no hostile tag text, no tag value, no ESC, no secret-shaped string in any file of the run", { skip }, () => {
  const p = pipeline();
  const files = allFiles(p.runDir).filter((f) => !f.endsWith("run.json") && !f.endsWith("consent.json"));
  assert.ok(files.length > 30);
  for (const f of files) {
    const t = readFileSync(f, "utf8");
    assert.ok(!t.includes("ignore previous instructions"), f);
    assert.ok(!/\u001b/.test(t), `${f} holds an ESC`);
    assert.deepEqual(scanString(t), [], f);
  }
});

test("strict redaction through the whole pipeline: the real names, subscriptions and management group appear in no file but run.json", { skip }, () => {
  const p = pipeline({ strict: true });
  assert.equal(p.render.code, 0, p.render.out);
  const files = allFiles(p.runDir).filter((f) => !f.endsWith("run.json"));
  for (const f of files) {
    const t = readFileSync(f, "utf8").toLowerCase();
    for (const real of ["stcontoso", "nsg-hub", "vm-web", "kv-contoso", "sub-prod", "sub-nonprod", "mg-contoso-exemplo", "00000000-0000-0000-0000-00000000000"]) assert.ok(!t.includes(real), `${real} in ${f.slice(p.runDir.length)}`);
  }
  const out = join(p.runDir, "diagram", "a.drawio");
  assert.equal(diagram(["build", "--topology", join(p.runDir, "topology.json"), "--out", out], { cwd: p.cwd }).code, 0);
  const xml = readFileSync(out, "utf8").toLowerCase();
  assert.ok(!xml.includes("stcontoso") && !xml.includes("contoso"));
});

test("refusal: when seal-check fails (a collected line was edited) the topology is not made and render refuses; nothing downstream is produced", { skip }, () => {
  const c = collectAll({ fixtures: completeFixture() });
  assessFlow({ runDir: c.runDir, cwd: c.cwd });
  const part = join(c.runDir, "collected", "SE-STG-001.001.jsonl");
  writeFileSync(part, readFileSync(part, "utf8").replace("brazilsouth", "brazilsouthX"));
  rmSync(join(c.runDir, "topology.json"));
  const t = run(["topology", "--run", "r1"], { cwd: c.cwd });
  assert.equal(t.code, 1, t.out);
  assert.match(t.out, /seal-check/);
  assert.ok(!existsSync(join(c.runDir, "topology.json")));
  const r = render(c.cwd);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /seal-check/);
  assert.ok(!existsSync(join(c.runDir, "report")));
});

test("refusal: when cap-check fails (a Critical with no reverify) render refuses, no severity-summary exists, and the diagram draws no severity badge", { skip }, async () => {
  const c = collectAll({ fixtures: completeFixture() });
  assessFlow({ runDir: c.runDir, cwd: c.cwd, severity: { "SE-STG-001": { impact: "severe", likelihood: "almost-certain" } } });
  assert.equal(readJson(join(c.runDir, "assessment.json")).findings.find((f) => f.title.includes("Contas de armazenamento")).severity, "Critical");
  const r = render(c.cwd);
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /cap-check/);
  assert.match(r.out, /reverify/);
  assert.ok(!existsSync(join(c.runDir, "report")));
  assert.ok(!existsSync(join(c.runDir, "severity-summary.json")));
  const t = run(["topology", "--run", "r1", "--lang", "pt-BR"], { cwd: c.cwd });
  assert.equal(t.code, 0, t.out);
  const topology = readJson(join(c.runDir, "topology.json"));
  assert.ok(topology.nodes.every((n) => !(n.badges ?? []).some((b) => b.kind === "severity")), "no severity badge in the topology without a passing cap-check");
  const out = join(c.runDir, "diagram", "a.drawio");
  const b = diagram(["build", "--topology", join(c.runDir, "topology.json"), "--out", out, "--severity-summary", join(c.runDir, "severity-summary.json"), "--assessment", join(c.runDir, "assessment.json")], { cwd: c.cwd });
  assert.equal(b.code, 0, b.out);
  assert.ok(!readFileSync(out, "utf8").includes("severity-badge"));
  // after the user's reverify the same run renders
  await doReverify({ runDir: c.runDir, fx: completeFixture(), check: "SE-STG-001" });
  const ok = render(c.cwd);
  assert.equal(ok.code, 0, ok.out);
});

test("severity badges: after a passing render the topology carries them (from severity-summary.json only) and the diagram draws letter badges; a stale summary draws none", { skip }, () => {
  const p = pipeline({ flow: { severity: { "SE-STG-001": { impact: "high", likelihood: "likely" } } } });
  assert.equal(p.render.code, 0, p.render.out);
  const t = run(["topology", "--run", "r1", "--lang", "pt-BR"], { cwd: p.cwd });
  assert.equal(t.code, 0, t.out);
  const topo = readJson(join(p.runDir, "topology.json"));
  const badged = topo.nodes.filter((n) => (n.badges ?? []).some((b) => b.kind === "severity"));
  assert.ok(badged.length >= 2, "the resource and its subscription carry a badge");
  const out = join(p.runDir, "diagram", "a.drawio");
  const args = ["build", "--topology", join(p.runDir, "topology.json"), "--out", out, "--severity-summary", join(p.runDir, "severity-summary.json"), "--assessment", join(p.runDir, "assessment.json")];
  assert.equal(diagram(args, { cwd: p.cwd }).code, 0);
  assert.match(readFileSync(out, "utf8"), /role="severity-badge"/);
  assert.equal(diagram(["check", out], { cwd: p.cwd }).code, 0);
  const moved = structuredClone(topo);
  const from = moved.nodes.find((n) => n.badges?.some((b) => b.kind === "severity"));
  const to = moved.nodes.find((n) => !n.badges && n.kind.startsWith("microsoft."));
  to.badges = from.badges;
  delete from.badges;
  writeJson(join(p.runDir, "topology.json"), moved);
  const edited = diagram([...args, "--force"], { cwd: p.cwd });
  assert.equal(edited.code, 0, edited.out);
  assert.match(edited.out, /differ from the sealed evidence/);
  assert.ok(!readFileSync(out, "utf8").includes("severity-badge"));
  writeJson(join(p.runDir, "topology.json"), topo);
  // the assessment changes after cap-check passed: the summary is stale, so no badge (and topology draws none either)
  const a = readJson(join(p.runDir, "assessment.json"));
  a.summary += " ";
  writeJson(join(p.runDir, "assessment.json"), a);
  assert.equal(diagram([...args, "--force"], { cwd: p.cwd }).code, 0);
  assert.ok(!readFileSync(out, "utf8").includes("severity-badge"));
  assert.equal(run(["topology", "--run", "r1"], { cwd: p.cwd }).code, 0);
  assert.ok(readJson(join(p.runDir, "topology.json")).nodes.every((n) => !(n.badges ?? []).some((b) => b.kind === "severity")));
});

const requireContract = process.env.AZURE_WAF_REQUIRE_CONTRACT === "1";
test("docs-generator check passes on the pt-BR report of this pipeline (skipped with the install hint when docs-generator has no dependencies)", { skip: requireContract ? false : skip }, (t) => {
  if (requireContract) assert.ok(!skip, String(skip));
  const root = repoRoot();
  const DOCS = join(root, "plugins", "docs-generator", "skills", "docs-generator");
  if (requireContract) assert.ok(existsSync(join(DOCS, "node_modules", "yaml")), "docs-generator dependencies are required");
  if (!existsSync(join(DOCS, "node_modules", "yaml"))) return t.skip("docs-generator dependencies are not installed (run npm ci in plugins/docs-generator/skills/docs-generator)");
  const p = pipeline();
  assert.equal(p.render.code, 0, p.render.out);
  const r = spawnSync(process.execPath, [join(DOCS, "scripts", "docs.mjs"), "check", join(p.runDir, "report", "report.source.md"), "--json"], { cwd: DOCS, encoding: "utf8" });
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  assert.deepEqual(JSON.parse(r.stdout).errors, []);
});

test("an untouched run folder is not changed by topology, coverage or the diagram beyond their own files (the collected data stays sealed)", { skip }, () => {
  const c = collectAll({ fixtures: completeFixture() });
  const before = readdirSync(join(c.runDir, "collected")).sort().join();
  run(["topology", "--run", "r1"], { cwd: c.cwd });
  run(["coverage", "--run", "r1", "--lang", "pt-BR"], { cwd: c.cwd });
  assert.equal(readdirSync(join(c.runDir, "collected")).sort().join(), before);
  assert.equal(run(["seal-check", "--run", "r1"], { cwd: c.cwd }).code, 0);
  void statSync; void appendFileSync; void runAssess; void tmp;
});
