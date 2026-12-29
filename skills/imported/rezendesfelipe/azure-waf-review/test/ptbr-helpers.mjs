// Helpers of the PR 2+3 tests: the topology, the diagram and the pt-BR pipeline over the synthetic tenant. No Azure, no network, no credential.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ENGINE, FIX, fixtureCopy, readJson, run, runAssess, tmp, writeJson } from "./helpers.mjs";

/** The sibling skill of the same plugin (plugins/azure-waf-review/skills/architecture-diagram). */
export const DIAGRAM_DIR = join(dirname(ENGINE), "architecture-diagram");
export const DIAGRAM = join(DIAGRAM_DIR, "scripts", "diagram.mjs");
export const hasDiagram = () => existsSync(DIAGRAM);
export const diagram = (args, { cwd } = {}) => {
  const r = spawnSync(process.execPath, [DIAGRAM, ...args], { cwd, encoding: "utf8" });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr, out: `${r.stdout}${r.stderr}` };
};
export const CONTROLS = join(ENGINE, "catalog", "azure-waf-controls.json");
export const SCOPE_FILE = join(ENGINE, "references", "scope.azure-waf.pt-BR.json");

/** The fixture tenant with a complete scope: both readable subscriptions are under the management group. */
export function completeFixture() {
  const d = fixtureCopy();
  const sc = readJson(join(d, "scope.json"));
  sc.containers = sc.visible;
  sc.expected = 2;
  writeJson(join(d, "scope.json"), sc);
  return d;
}

/** plan, collect, map, questionnaire, coverage and topology, all in pt-BR, through the command line. */
export function collectAll({ fixtures = FIX, id = "r1", cwd = tmp("waf-cwd-"), strict = false, lang = "pt-BR", env = {} } = {}) {
  const state = tmp("waf-state-");
  const e = { XDG_STATE_HOME: state, LOCALAPPDATA: state, ...env };
  const steps = [
    ["plan", "--run-id", id, "--fixtures", fixtures, ...(strict ? ["--redact", "strict"] : [])],
    ["collect", "--run", id, "--fixtures", fixtures],
    ["map", "--run", id, "--lang", lang],
    ["questionnaire", "--run", id],
    ["coverage", "--run", id, "--lang", lang],
    ["topology", "--run", id, "--lang", lang],
  ];
  const outs = [];
  for (const s of steps) {
    const r = run(s, { cwd, env: e });
    outs.push({ step: s[0], ...r });
    if (r.code !== 0) throw new Error(`${s.join(" ")} exited ${r.code}: ${r.out}`);
  }
  return { cwd, runDir: join(cwd, "waf-review", id), id, env: e, outs };
}

/** The agent's assess flow over the map, with the shipped scope file and the shipped control list (the REAL assess.mjs). */
export function assessFlow({ runDir, cwd, severity = {}, only = null, summary = null, extraEvidence = [], extraFindings = [], stopAt = null }) {
  const collected = join(runDir, "collected");
  const must = (r, what) => { if (r.code !== 0) throw new Error(`${what}: ${r.out}`); return r; };
  must(runAssess(["init", "--out", runDir, "--root", collected, "--model", "test-model", "--client", "Cliente Exemplo", "--title", "Revisão Well-Architected", "--author", "Autor Exemplo", "--version", "1.0", "--date", "2026-11-25", "--lang", "pt-BR", "--scope-file", SCOPE_FILE]), "init");
  // what coverage.json says was not verified goes into the scope (out of scope) and the open questions into the decisions, as SKILL.md says
  const cov = readJson(join(runDir, "coverage.json"));
  const first = readJson(join(runDir, "assessment.json"));
  first.scope.out = [...first.scope.out, ...cov.scopeOut];
  first.decisions = cov.decisions.map((text) => ({ text }));
  writeJson(join(runDir, "assessment.json"), first);
  must(runAssess(["inventory", "--out", runDir]), "inventory");
  const map = readJson(join(runDir, "map.json"));
  const a = readJson(join(runDir, "assessment.json"));
  const checkOf = Object.fromEntries(Object.entries(map.checks).filter(([, c]) => c.finding).map(([k, c]) => [c.finding, k]));
  const keep = (f) => !only || only.includes(checkOf[f.id]);
  const fs = map.findings.filter(keep).map((f) => ({ ...f, ...(severity[checkOf[f.id]] ?? { impact: "low", likelihood: "likely" }), effort: "M", rationale: { impact: "Impacto sintético para o teste.", likelihood: "Probabilidade sintética para o teste." } }));
  a.findings = [...fs, ...extraFindings];
  const used = new Set(a.findings.flatMap((f) => f.evidence));
  a.evidence = [...map.evidence.filter((e) => used.has(e.id)), ...extraEvidence];
  writeJson(join(runDir, "assessment.json"), a);
  if (stopAt === "merge") return { map, assessment: a };
  const v = runAssess(["verify", "--out", runDir, "--catalog", `azure-waf=${CONTROLS}`]);
  if (v.code !== 0) throw new Error(`verify: ${v.out}`);
  must(runAssess(["classify", "--out", runDir]), "classify");
  const b = readJson(join(runDir, "assessment.json"));
  b.actions = b.findings.filter((f) => ["Critical", "High", "Medium"].includes(f.severity)).map((f, i) => ({ id: `A-${100 + i}`, title: `Tratar ${f.id}`, addresses: [f.id], wave: 1, effort: "M", risk: "low", dependsOn: [] }));
  writeJson(join(runDir, "assessment.json"), b);
  must(runAssess(["check", "--out", runDir]), "check");
  const c = readJson(join(runDir, "assessment.json"));
  c.summary = summary ?? `Revisão técnica com {{count.findings}} achados.\n\n${readJson(join(runDir, "coverage.json")).summaryTable ?? ""}`;
  writeJson(join(runDir, "assessment.json"), c);
  return { map, assessment: readJson(join(runDir, "assessment.json")) };
}

export const render = (cwd, id = "r1") => run(["render", "--run", id], { cwd });
export { FIX, readJson, run, runAssess, tmp, writeJson, existsSync, readFileSync, writeFileSync };
