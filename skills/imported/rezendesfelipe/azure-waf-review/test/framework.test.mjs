// Task 3.2: the framework `azure-waf` is registered through the scope file and every control of a finding is checked against the
// shipped list of ids (assess.mjs verify --catalog azure-waf=<file>). The REAL assess.mjs. Written before the implementation (red first).
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { loadCatalog } from "../scripts/lib/catalog.mjs";
import { ENGINE, hasAssess, readJson, runAssess, tmp, writeJson } from "./helpers.mjs";
import { CONTROLS, SCOPE_FILE, assessFlow, collectAll, completeFixture } from "./ptbr-helpers.mjs";

const skip = !hasAssess() && "the assessment-report plugin is not in this checkout";

test("azure-waf-controls.json is the flat list of the ids of waf-ids.json (59 ids), derived and in order", () => {
  const ids = readJson(CONTROLS);
  const waf = readJson(join(ENGINE, "catalog", "waf-ids.json"));
  const want = Object.values(waf.checklists).flatMap((l) => Object.keys(l.ids));
  assert.deepEqual(ids, want);
  assert.equal(ids.length, 59);
  assert.ok(ids.includes("SE:06") && !ids.includes("SE:99"));
  assert.deepEqual([...loadCatalog().wafIds.keys()].sort(), [...ids].sort());
});

test("the scope file registers azure-waf with a version label, the read date and the URL, and states what is out of scope", () => {
  const s = readJson(SCOPE_FILE);
  assert.equal(s.lang, "pt-BR");
  const f = s.frameworks.find((x) => x.id === "azure-waf");
  assert.ok(f);
  assert.match(f.version, /2025-10-30/);
  assert.match(f.version, /2026-06-26/);
  assert.equal(f.date, "2026-11-25");
  assert.equal(f.retrievedAt, "2026-11-25");
  assert.match(f.url, /^https:\/\/learn\.microsoft\.com\/azure\/well-architected\//);
  const out = s.out.join("\n");
  assert.match(out, /nenhuma alteração|somente leitura/i);
  assert.match(out, /Entra/);
  assert.match(out, /não verificado/i);
  assert.ok(s.in.length >= 1 && s.assumptions.length >= 1);
});

test("assess.mjs init accepts the scope file and the framework reaches assessment.json", { skip }, () => {
  const { runDir } = collectAll({ fixtures: completeFixture() });
  const r = runAssess(["init", "--out", runDir, "--root", join(runDir, "collected"), "--model", "test-model", "--client", "Cliente Exemplo", "--title", "Revisão", "--author", "Autor Exemplo", "--version", "1.0", "--date", "2026-11-25", "--lang", "pt-BR", "--scope-file", SCOPE_FILE]);
  assert.equal(r.code, 0, r.out);
  const a = readJson(join(runDir, "assessment.json"));
  assert.equal(a.frameworks[0].id, "azure-waf");
  assert.equal(a.meta.lang, "pt-BR");
});

test("every control of every finding that map writes is in the shipped list: verify passes and marks each control as pass", { skip }, () => {
  const { runDir } = collectAll({ fixtures: completeFixture() });
  const { assessment } = assessFlow({ runDir });
  assert.ok(assessment.findings.length >= 15);
  const v = runAssess(["verify", "--out", runDir, "--catalog", `azure-waf=${CONTROLS}`, "--json"]);
  assert.equal(JSON.parse(v.out.slice(v.out.indexOf("{"))).ok, true, v.out);
  const controls = readJson(join(runDir, "assessment.json")).verification.controls;
  assert.ok(controls.length > 0 && controls.every((c) => c.status === "pass"), JSON.stringify(controls.filter((c) => c.status !== "pass")));
});

test("an unknown WAF id (SE:99) fails the consistency check of assessment-report", { skip }, () => {
  const { runDir } = collectAll({ fixtures: completeFixture() });
  const { assessment } = assessFlow({ runDir, stopAt: "merge" });
  assessment.findings[0].controls.push({ framework: "azure-waf", controlId: "SE:99" });
  writeJson(join(runDir, "assessment.json"), assessment);
  const bad = runAssess(["verify", "--out", runDir, "--catalog", `azure-waf=${CONTROLS}`]);
  assert.equal(bad.code, 1, bad.out);
  assert.match(bad.out, /SE:99/);
});

test("without a catalog the mapping is kept but labeled unchecked (the control the catalog is for)", { skip }, () => {
  const { runDir } = collectAll({ fixtures: completeFixture() });
  assessFlow({ runDir, stopAt: "merge" });
  const v = runAssess(["verify", "--out", runDir, "--json"]);
  assert.equal(v.code, 0, v.out);
  const controls = readJson(join(runDir, "assessment.json")).verification.controls;
  assert.ok(controls.length > 0 && controls.every((c) => c.status === "unchecked"), JSON.stringify(controls.slice(0, 3)));
  void tmp;
});
