import assert from "node:assert/strict";
import { test } from "node:test";
import { join } from "node:path";
import { appendFileSync, readFileSync } from "node:fs";
import { diagram, hasDiagram, collectAll, completeFixture, SCOPE_FILE, CONTROLS, readJson, writeJson, run, runAssess } from "./ptbr-helpers.mjs";
import { hasAssess } from "./helpers.mjs";

test("resume after inventory without replacing work, trusting changed input or inventing answers", { skip: !hasAssess() }, () => {
  const { cwd, runDir } = collectAll({ fixtures: completeFixture() });
  const assess = (...args) => runAssess([...args, "--out", runDir]);
  const prepare = () => run(["prepare-assessment", "--run", "r1"], { cwd });
  const file = join(runDir, "assessment.json");
  const mapFile = join(runDir, "map.json");
  const map = readJson(mapFile);
  const init = assess("init", "--root", join(runDir, "collected"), "--model", "test-model", "--client", "Exemplo", "--title", "Teste", "--author", "Tester", "--version", "1.0", "--date", "2026-11-25", "--lang", "pt-BR", "--scope-file", SCOPE_FILE);
  assert.equal(init.code, 0, init.out);
  assert.notEqual(prepare().code, 0);
  assert.equal(assess("inventory").code, 0);
  const before = readFileSync(file, "utf8");
  assert.match(prepare().out, /QUESTIONNAIRE_INPUT_REQUIRED/);
  writeJson(join(runDir, "questionnaire.answers.json"), { answers: [] });
  assert.equal(run(["coverage", "--run", "r1", "--lang", "pt-BR"], { cwd }).code, 0);
  writeJson(mapFile, { ...map, findings: [] });
  assert.match(prepare().out, /differs from sealed/);
  assert.equal(readFileSync(file, "utf8"), before);
  writeJson(mapFile, map);
  const result = prepare();
  assert.equal(result.code, 0, result.out);
  const draft = readJson(file);
  assert.deepEqual(draft.findings, map.findings);
  assert.ok(draft.decisions.length > 0);
  assert.deepEqual(draft.evidence.map(e => e.id), draft.findings.flatMap(f => f.evidence));
  assert.notEqual(prepare().code, 0);
  assert.deepEqual(readJson(file), draft);
  for (const f of draft.findings) Object.assign(f, { impact: "low", likelihood: "likely", effort: "M", rationale: { impact: "Synthetic impact", likelihood: "Synthetic likelihood" } });
  writeJson(file, draft);
  const verified = assess("verify", "--catalog", "azure-waf=" + CONTROLS);
  assert.equal(verified.code, 0, verified.out);
  assert.equal(assess("classify").code, 0);
  const classified = readJson(file);
  classified.actions = classified.findings.filter(f => ["Critical", "High", "Medium"].includes(f.severity)).map((f, i) => ({
    id: `A-${100 + i}`, title: `Tratar ${f.id}`, addresses: [f.id], wave: 1, effort: "M", risk: "low", dependsOn: [],
  }));
  writeJson(file, classified);
  const checked = assess("check");
  assert.equal(checked.code, 0, checked.out);
  const ready = readJson(file);
  ready.summary = "Revisão com {{count.findings}} achados.\n\n" + readJson(join(runDir, "coverage.json")).summaryTable;
  writeJson(file, ready);
  const rendered = run(["render", "--run", "r1"], { cwd });
  assert.equal(rendered.code, 0, rendered.out);
  assert.match(readFileSync(join(runDir, "report/report.md"), "utf8"), /Resumo executivo/);
  if (hasDiagram()) {
    for (const mode of ["findings", "dependencies", "iam"]) {
      const topology = run(["topology", "--run", "r1", "--mode", mode, "--lang", "pt-BR"], { cwd });
      assert.equal(topology.code, 0, topology.out);
      const source = join(runDir, mode === "findings" ? "topology.json" : `topology-${mode}.json`);
      const target = join(runDir, "diagram", mode + ".drawio");
      const built = diagram(["build", "--topology", source, "--out", target, "--lang", "pt-BR"], { cwd });
      assert.equal(built.code, 0, built.out);
      const checkedDiagram = diagram(["check", target], { cwd });
      assert.equal(checkedDiagram.code, 0, checkedDiagram.out);
    }
  }
  appendFileSync(join(runDir, "collected", draft.evidence[0].path), "tampered");
  assert.match(prepare().out, /seal-check failed/);
});
