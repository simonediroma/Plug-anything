// The pt-BR side of the skill: the Portuguese twin of every check text, `map --lang pt-BR`, `coverage --lang pt-BR`.
// Portuguese twins live in catalog/pt-BR.json and participate in the catalog hash.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { loadCatalog } from "../scripts/lib/catalog.mjs";
import { ENGINE, readJson, run } from "./helpers.mjs";
import { collectAll, completeFixture } from "./ptbr-helpers.mjs";

const PT = () => readJson(join(ENGINE, "catalog", "pt-BR.json"));

test("catalog/pt-BR.json has a title, a proves and a doesNotProve for every check, and nothing for a check that does not exist", () => {
  const cat = loadCatalog();
  const pt = PT();
  const ids = cat.checks.map((c) => c.id).sort();
  assert.deepEqual(Object.keys(pt.checks).sort(), ids);
  for (const c of cat.checks) for (const k of ["title", "proves", "doesNotProve"]) assert.ok(typeof pt.checks[c.id][k] === "string" && pt.checks[c.id][k].trim().length > 8, `${c.id}.${k}`);
});

test("the Portuguese twins are Portuguese (accented words, no copy of the English text) and keep the facts that matter", () => {
  const cat = loadCatalog();
  const pt = PT();
  for (const c of cat.checks) {
    assert.notEqual(pt.checks[c.id].title, c.title, c.id);
    assert.notEqual(pt.checks[c.id].doesNotProve, c.doesNotProve, c.id);
  }
  const text = Object.values(pt.checks).map((x) => `${x.title} ${x.proves} ${x.doesNotProve}`).join(" ");
  assert.match(text, /não|ção|ões|são/);
  // the caveats of the three join checks survive the translation
  for (const id of ["SE-GOV-001", "RE-BKP-001", "PE-ASP-001"]) assert.match(pt.checks[id].doesNotProve, /M-3/, id);
  assert.match(pt.checks["SE-GOV-001"].doesNotProve, /FALSO POSITIVO/);
  assert.match(pt.checks["RE-BKP-001"].doesNotProve, /falso negativo/i);
  assert.match(pt.checks["CO-TAG-001"].doesNotProve, /costcenter/);
  assert.ok(!/\bhttps?:\/\//.test(text));
});

test("map --lang pt-BR writes the finding texts in Portuguese, with the check, the query hash, the part and the doesNotProve sentence in Portuguese", () => {
  const { runDir } = collectAll({ fixtures: completeFixture() });
  const map = readJson(join(runDir, "map.json"));
  const cat = loadCatalog();
  const pt = PT();
  const f = map.findings.find((x) => x.id === map.checks["SE-STG-001"].finding);
  assert.equal(f.title, pt.checks["SE-STG-001"].title);
  assert.match(f.statement, /SE-STG-001/);
  assert.match(f.statement, /encontrou \d+ item/);
  assert.match(f.statement, /[0-9a-f]{12}/);
  assert.match(f.statement, /SE-STG-001\.001\.jsonl/);
  assert.ok(f.statement.includes(pt.checks["SE-STG-001"].doesNotProve));
  assert.ok(!f.statement.includes(cat.checks.find((c) => c.id === "SE-STG-001").doesNotProve), "no English twin in a Portuguese finding");
  for (const x of map.findings) assert.ok(!/ found | offender|Check [A-Z]{2}-/.test(x.statement), x.id);
  assert.equal(map.lang, "pt-BR");
});

test("map keeps its machine fields identical in both languages (evidence, controls, per-check bookkeeping), so cap-check and reverify do not care", () => {
  const { cwd, runDir } = collectAll({ fixtures: completeFixture() });
  const ptMap = readJson(join(runDir, "map.json"));
  const en = run(["map", "--run", "r1", "--lang", "en"], { cwd });
  assert.equal(en.code, 0, en.out);
  const enMap = readJson(join(runDir, "map.json"));
  assert.deepEqual(enMap.evidence, ptMap.evidence);
  assert.deepEqual(enMap.checks, ptMap.checks);
  assert.deepEqual(enMap.findings.map((f) => [f.id, f.evidence, f.controls]), ptMap.findings.map((f) => [f.id, f.evidence, f.controls]));
  assert.notDeepEqual(enMap.findings.map((f) => f.title), ptMap.findings.map((f) => f.title));
  assert.equal(run(["map", "--run", "r1", "--lang", "es"], { cwd }).code, 2);
  assert.equal(run(["map", "--run", "r1"], { cwd }).code, 0, "the default is English, as before");
  assert.equal(readJson(join(runDir, "map.json")).lang, "en");
});

test("the join caveat and the incomplete-scope caveat are in Portuguese too", () => {
  const { runDir } = collectAll({});
  const map = readJson(join(runDir, "map.json"));
  const gov = map.findings.find((f) => f.id === map.checks["SE-GOV-001"].finding);
  assert.match(gov.statement, /paginou os dois lados/);
  assert.match(gov.statement, /lado direito/);
  assert.match(gov.statement, /M-3/);
  const stg = map.findings.find((f) => f.id === map.checks["SE-STG-001"].finding);
  assert.match(stg.statement, /escopo (foi )?incompleto/i);
});

test("coverage --lang pt-BR writes coverage.md in Portuguese with the counts of the manifest, the reasons, and every not-verified item with its question", () => {
  const { runDir } = collectAll({ fixtures: completeFixture() });
  const md = readFileSync(join(runDir, "coverage.md"), "utf8");
  const cov = readJson(join(runDir, "coverage.json"));
  assert.match(md, /^# Cobertura/m);
  assert.match(md, /Azure MCP: não usado/);
  for (const p of ["Segurança", "Confiabilidade", "Otimização de custos", "Excelência operacional", "Eficiência de desempenho"]) assert.ok(md.includes(p), p);
  assert.match(md, /não verificad/i);
  assert.match(md, /sem API/);
  assert.match(md, /nenhum achado no que foi avaliado/i);
  assert.ok(!/compliant|conforme|sem problemas|nota \d/i.test(md), "no score, no 'compliant', no 'no problems'");
  // the numbers equal the manifest's
  const m = readJson(join(runDir, "collected", "manifest.json"));
  const sealed = Object.values(m.checks).filter((e) => ["fail", "pass", "not-applicable"].includes(e.state)).length;
  const sum = Object.values(cov.pillars).reduce((s, p) => s + p.evaluatedSealed, 0);
  assert.equal(sum, sealed);
  // the open questions are listed with the question text
  assert.match(md, /Itens não verificados/);
  assert.match(md, /Os objetivos de tempo e ponto de recuperação/);
  assert.equal(cov.lang, "pt-BR");
  assert.ok(Array.isArray(cov.notVerified) && cov.notVerified.length >= 3);
  assert.ok(cov.notVerified.every((x) => x.check && x.reason && typeof x.title === "string"));
});

test("coverage keeps the English text by default and writes a summary table for the executive summary in the chosen language", () => {
  const { cwd, runDir } = collectAll({ fixtures: completeFixture() });
  const en = run(["coverage", "--run", "r1"], { cwd });
  assert.equal(en.code, 0, en.out);
  assert.match(readFileSync(join(runDir, "coverage.md"), "utf8"), /^# Coverage/m);
  const cov = readJson(join(runDir, "coverage.json"));
  assert.equal(cov.lang, "en");
  assert.match(cov.summaryTable, /^\| Pillar/);
  const pt = run(["coverage", "--run", "r1", "--lang", "pt-BR"], { cwd });
  assert.equal(pt.code, 0, pt.out);
  const covPt = readJson(join(runDir, "coverage.json"));
  assert.match(covPt.summaryTable, /^\| Pilar/);
  assert.equal(covPt.summaryTable.split("\n").length, 7, "a header, a separator and five pillars");
  assert.equal(run(["coverage", "--run", "r1", "--lang", "fr"], { cwd }).code, 2);
});
