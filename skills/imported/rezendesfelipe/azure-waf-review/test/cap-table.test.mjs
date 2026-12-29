// Task 3.4: the cap rule of Decision 7, one test per row of the table, with the REAL assess.mjs (verify, classify) and waf.mjs cap-check.
// The rule is applied by the existing rules of assessment-report plus cap-check; this file proves the table, row by row, and that
// CAP_TABLE (the table as data in map.json) has exactly these rows. A table-driven test: rows are data, the runner is one function.
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { CAP_TABLE } from "../scripts/lib/reports.mjs";
import { doReverify, completeFixture } from "./prod-helpers.mjs";
import { hasAssess, planAndCollect, readJson, run, runAssess, tmp, writeJson } from "./helpers.mjs";

const skip = !hasAssess() && "the assessment-report plugin is not in this checkout";
const SEVERE = { impact: "severe", likelihood: "almost-certain", effort: "M", rationale: { impact: "synthetic", likelihood: "synthetic" } };
const MCP = (id) => ({ id, kind: "statement", source: "azure-mcp:storage/account get", date: "2026-11-25", text: "Resposta transcrita pelo modelo (sintética): o acesso público de blobs está ligado." });
const QA = (id) => ({ id, kind: "statement", source: "questionário: responsável pela plataforma", date: "2026-11-25", text: "Resposta do responsável (sintética): não há alvos de recuperação definidos." });

/** A run over the complete fixture with the assess flow stopped before verify; `build` gets the map and returns the findings and evidence. */
function start(build) {
  const fx = completeFixture();
  const pc = planAndCollect({ fixtures: fx });
  if (pc.collect.code !== 0) throw new Error(pc.collect.out);
  const { cwd, runDir } = pc;
  run(["map", "--run", "r1"], { cwd });
  const map = readJson(join(runDir, "map.json"));
  const r = runAssess(["init", "--out", runDir, "--root", join(runDir, "collected"), "--model", "test-model", "--client", "Cliente Exemplo", "--title", "Teste", "--author", "Autor", "--version", "1.0", "--date", "2026-11-25", "--lang", "pt-BR"]);
  if (r.code !== 0) throw new Error(r.out);
  runAssess(["inventory", "--out", runDir]);
  const a = readJson(join(runDir, "assessment.json"));
  const sealed = map.evidence.find((e) => e.path === "SE-STG-001.001.jsonl");
  const { evidence, finding } = build({ sealed, map });
  a.evidence = evidence;
  a.findings = [{ id: "F-001", title: "Achado de teste", statement: "Afirmação de teste.", ...SEVERE, ...finding }];
  writeJson(join(runDir, "assessment.json"), a);
  let v = runAssess(["verify", "--out", runDir]);
  // a finding with no evidence cannot be repaired: after two repair attempts the engine demotes it by code (Not verified)
  for (let i = 0; i < 2 && v.code !== 0; i++) v = runAssess(["verify", "--out", runDir]);
  const c = runAssess(["classify", "--out", runDir]);
  return { cwd, runDir, fx, verify: v, classify: c, finding: readJson(join(runDir, "assessment.json")).findings[0] };
}

const ROWS = [
  { row: "collector-sealed JSONL line", build: ({ sealed }) => ({ evidence: [sealed], finding: { evidence: [sealed.id] } }), confidence: "verified", severity: "Critical", gate: "reverify" },
  { row: "Azure MCP answer typed by the model", build: () => ({ evidence: [MCP("E-001")], finding: { evidence: ["E-001"] } }), confidence: "reported", severity: ["Medium", "Low", "Info"], gate: null },
  { row: "questionnaire answer", build: () => ({ evidence: [QA("E-001")], finding: { evidence: ["E-001"] } }), confidence: "reported", severity: ["Medium", "Low", "Info"], gate: null },
  { row: "MCP answer and sealed line for the same check and ARM id", build: ({ sealed }) => ({ evidence: [sealed, MCP("E-901")], finding: { evidence: [sealed.id, "E-901"] } }), confidence: "verified", severity: "Critical", gate: "reverify" },
  { row: "nothing", build: () => ({ evidence: [], finding: { evidence: [] } }), confidence: "unverified", severity: ["n/a"], gate: null },
];

test("the cap table of map.json has exactly the rows of Decision 7, in this order", () => {
  assert.deepEqual(CAP_TABLE.map((r) => r.source.toLowerCase()), [
    "collector-sealed jsonl line", "azure mcp answer typed by the model", "questionnaire answer", "mcp answer and sealed line for the same check and arm id", "nothing"]);
  assert.deepEqual(ROWS.map((r) => r.row.toLowerCase()), CAP_TABLE.map((r) => r.source.toLowerCase()));
  assert.equal(CAP_TABLE[0].evidenceKind, "file");
  assert.equal(CAP_TABLE[1].evidenceKind, "statement");
  assert.match(CAP_TABLE[1].severityCeiling, /Medium/);
});

for (const r of ROWS) {
  test(`cap table row: ${r.row}`, { skip }, () => {
    const s = start(r.build);
    assert.equal(s.classify.code, 0, `${s.verify.out}${s.classify.out}`);
    assert.equal(s.finding.confidence, r.confidence, `${s.finding.confidence} ${s.finding.severity}`);
    if (Array.isArray(r.severity)) assert.ok(r.severity.includes(s.finding.severity), `severity ${s.finding.severity} is not within ${r.severity}`);
    else assert.equal(s.finding.severity, r.severity);
    if (["reported", "corroborated", "unverified"].includes(s.finding.confidence)) assert.ok(!["Critical", "High"].includes(s.finding.severity), "only a verified finding can be High or Critical");
  });
}

test("cap table rows 1 and 4: a Critical finding is refused by cap-check without a reverify and passes with a matching one (table: Critical with and without a passing reverify)", { skip }, async () => {
  for (const r of ROWS.filter((x) => x.gate === "reverify")) {
    const s = start(r.build);
    assert.equal(s.finding.severity, "Critical");
    const refused = run(["cap-check", "--run", "r1"], { cwd: s.cwd });
    assert.equal(refused.code, 1, `${r.row}: ${refused.out}`);
    assert.match(refused.out, /reverify/);
    const rec = await doReverify({ runDir: s.runDir, fx: s.fx, check: "SE-STG-001" });
    assert.equal(rec.state, "match");
    const ok = run(["cap-check", "--run", "r1"], { cwd: s.cwd });
    assert.equal(ok.code, 0, `${r.row}: ${ok.out}`);
  }
});

test("a Critical resting only on a statement is impossible: classify caps it, and cap-check has nothing to refuse because no Critical exists", { skip }, () => {
  const s = start(ROWS[1].build);
  assert.notEqual(s.finding.severity, "Critical");
  const ok = run(["cap-check", "--run", "r1"], { cwd: s.cwd });
  assert.equal(ok.code, 0, ok.out);
  void tmp;
});
