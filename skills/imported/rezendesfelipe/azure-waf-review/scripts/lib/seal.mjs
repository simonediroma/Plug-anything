// seal-check: the manifest against the files, the catalog, run.json and the assessed root. Tamper-EVIDENT (hash checks), not
// tamper-proof against someone who can write the manifest and run.json together (the guard of PR 4 keeps the model from writing
// collected/). Everything in collected/ must be accounted for: the manifest, summary/<pillar>.md files and the sealed parts.
import { existsSync, lstatSync, readdirSync, realpathSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { PILLARS, inventoryQuerySha, querySha } from "./catalog.mjs";
import { readConsent } from "./consent.mjs";
import { buildCoverage, coverageMarkdown, readAnswers, summaryTexts } from "./reports.mjs";
import { assertNotLink, readRegular, runSha, sha256, stableStringify } from "./util.mjs";

export const PART_FILE = /^[A-Z]{2}-[A-Z]{1,5}-\d{3}\.\d{3}\.jsonl$/;
const real = (p) => (realpathSync.native ?? realpathSync)(p);
const same = (a, b) => (process.platform === "win32" || process.platform === "darwin" ? a.toLowerCase() === b.toLowerCase() : a === b);
const sumLines = (e) => (e.parts ?? []).reduce((a, p) => a + (Number.isInteger(p.lines) ? p.lines : 0), 0);

const SCOPE_FIELDS = ["kind", "managementGroup", "subscriptions", "visible", "expected", "containers", "notCovered", "complete"];
const pick = (o) => Object.fromEntries(SCOPE_FIELDS.map((k) => [k, o?.[k]]));

/**
 * @param {{runDir: string, catalog: object, requireAssessment?: boolean, assessmentText?: string|Buffer, regeneratingCoverage?: boolean}} o
 *   requireAssessment: a missing assessment.json is a failure (the render wrapper sets it); assessmentText: the snapshot the caller gates,
 *   used instead of re-reading the file (so the gate and the renderer see the same bytes).
 * @returns {{ok: boolean, problems: string[], notes: string[]}}
 */
export function sealCheck({ runDir, catalog, requireAssessment = false, assessmentText, regeneratingCoverage = false }) {
  const problems = [];
  const notes = [];
  const collected = join(runDir, "collected");
  try { assertNotLink(collected); }
  catch (e) { return { ok: false, problems: [e.message], notes }; }
  const mpath = join(collected, "manifest.json");
  let manifest = null;
  if (!existsSync(mpath)) problems.push("collected/manifest.json is missing: nothing is sealed");
  else {
    try {
      manifest = JSON.parse(readRegular(mpath).toString("utf8"));
      if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) problems.push("manifest.json must contain an object");
    } catch (e) { problems.push(e.code === "ELOOP" || e.code === "ENOTREG" ? "manifest.json must be a regular file" : `collected/manifest.json is not valid JSON (${e.message})`); }
  }
  let run = null;
  try {
    run = JSON.parse(readRegular(join(runDir, "run.json")).toString("utf8"));
    if (!run || typeof run !== "object" || Array.isArray(run)) problems.push("run.json must contain an object");
  } catch { problems.push("run.json is missing or not valid JSON: the scope of the run is not sealed"); }

  if (manifest) {
    for (const [key, hash] of Object.entries(catalog.files)) {
      if (manifest.catalog?.files?.[key] !== hash || run?.catalog?.files?.[key] !== hash) problems.push(`catalog ${key} differs from the shipped files`);
    }
    if (manifest.catalog?.sha256 !== catalog.sha256) problems.push(`catalog hash differs: the manifest says ${String(manifest.catalog?.sha256).slice(0, 12)}, the shipped catalog is ${catalog.sha256.slice(0, 12)}`);
    if (run) {
      if (manifest.run?.sha256 !== runSha(run)) problems.push("run.json differs from the one sealed in the manifest (it was edited after collect, or the manifest has no run hash): the scope, pillars, redaction and budget of the run are not trusted");
      if (manifest.runId !== run.runId) problems.push(`the manifest is for run id ${JSON.stringify(manifest.runId)} and run.json for ${JSON.stringify(run.runId)}`);
      if (manifest.redact !== run.redact) problems.push(`the manifest says redact=${manifest.redact} and run.json says redact=${run.redact}`);
    }
    if (run) problems.push(...consentBinding({ runDir, run, manifest }));
    const listed = new Set();
    for (const [id, e] of Object.entries(manifest.checks ?? {})) {
      const check = catalog.checks.find((c) => c.id === id);
      if (!check) { problems.push(`${id}: not in the shipped catalog`); continue; }
      if (e.catalogSha256 !== catalog.sha256) problems.push(`${id}: catalog hash of the entry differs from the shipped catalog`);
      const q = querySha(check);
      if (q && e.querySha256 && (e.querySha256.evaluated !== q.evaluated || e.querySha256.violations !== q.violations)) problems.push(`${id}: query hash differs from the shipped catalog (the query changed after collection)`);
      problems.push(...partProblems({ collected, id, e, listed }));
      // counts and states must agree with the parts
      const n = sumLines(e);
      const has = (e.parts ?? []).length > 0;
      if (e.state === "fail" && !(has && e.violations > 0 && n === e.violations)) problems.push(`${id}: state fail but violations (${e.violations}) does not equal the lines of its parts (${n})`);
      else if (e.state === "pass" && !(has && n === 0 && e.evaluated > 0 && e.violations === 0)) problems.push(`${id}: state pass needs parts with no line, evaluated above zero and no violation`);
      else if (e.state === "not-applicable" && !(has && n === 0 && e.evaluated === 0 && e.violations === 0)) problems.push(`${id}: state not-applicable needs evaluated zero and no line`);
      else if (!["fail", "pass", "not-applicable"].includes(e.state) && has) problems.push(`${id}: state ${e.state} must not have parts`);
      if (e.source === "collector" && run?.scope) {
        const s = run.scope;
        if (e.scopeComplete !== s.complete || e.visibleSubscriptions !== s.visible || e.expectedSubscriptions !== s.expected) problems.push(`${id}: the scope recorded in the entry (complete=${e.scopeComplete}, visible=${e.visibleSubscriptions}, expected=${e.expectedSubscriptions}) differs from run.json`);
        if (s.complete === false && (e.state === "pass" || e.state === "not-applicable")) problems.push(`${id}: a clean result with an incomplete scope must be scope-incomplete, not ${e.state}`);
      }
    }
    if (manifest.inventory) problems.push(...inventoryProblems({ collected, catalog, run, inv: manifest.inventory, listed }));
    else if (run?.inventoryExpected && !skippedInventory(manifest, catalog, run)) problems.push("run.json expects an inventory but the manifest seals none and does not validly say it was skipped (--pillar or --check, with checks still missing): it was removed after collect, or collect never ran in full");
    else notes.push("no inventory is sealed in this run (collected before the inventory existed, or with --pillar or --check): the topology says so and draws no inventory");
    // everything in collected/ must be accounted for
    if (existsSync(collected)) {
      for (const name of readdirSync(collected)) {
        let st;
        try { st = lstatSync(join(collected, name)); } catch { continue; }
        if (name === "manifest.json") { if (st.isSymbolicLink() || !st.isFile()) problems.push("manifest.json must be a regular file"); continue; }
        if (name === "summary") {
          if (st.isSymbolicLink() || !st.isDirectory()) { problems.push("summary must be a plain folder"); continue; }
          for (const f of readdirSync(join(collected, "summary"))) {
            const fs = lstatSync(join(collected, "summary", f));
            if (!(fs.isFile() && !fs.isSymbolicLink() && /^[a-z]+\.md$/.test(f) && PILLARS.includes(f.slice(0, -3)))) problems.push(`summary/${f}: not a summary file of a pillar (a stranger in collected/summary)`);
          }
          continue;
        }
        if (listed.has(name) && st.isFile() && !st.isSymbolicLink()) continue;
        if (st.isSymbolicLink()) problems.push(`${name}: a symbolic link in collected/`);
        else problems.push(`${name}: not in the manifest (a stranger in collected/; every file there must be sealed)`);
      }
    }
  }
  if (manifest) problems.push(...summaryProblems({ runDir, catalog, manifest }));
  if (!regeneratingCoverage && !problems.length) problems.push(...coverageProblems({ runDir, catalog, manifest, run }));
  // the assessed root: the model writes scope.root in assessment.json, so it is compared by real path
  const apath = join(runDir, "assessment.json");
  if (assessmentText === undefined && !existsSync(apath) && requireAssessment) problems.push("assessment.json does not exist: render and the final seal need the assessment the model wrote");
  else if (assessmentText === undefined && !existsSync(apath)) notes.push("assessment.json does not exist yet: the scope.root seal was NOT checked (waf.mjs render, in PR 1b, requires the file and this seal)");
  else {
    let a = null;
    try { a = JSON.parse(assessmentText !== undefined ? String(assessmentText) : readRegular(apath).toString("utf8")); } catch (e) { problems.push(`assessment.json is not valid JSON (${e.message})`); }
    if (a) {
      const root = a?.scope?.root;
      if (typeof root !== "string" || !root) problems.push("assessment.json has no scope.root: the assessed root must be <run>/collected");
      else if (!isAbsolute(root)) problems.push(`scope.root "${root}" is not an absolute path; it must resolve to ${collected}`);
      else {
        let r = null;
        try { r = real(root); } catch { problems.push(`scope.root "${root}" does not exist; it must resolve to ${collected}`); }
        if (r !== null && existsSync(collected) && !same(r, real(collected))) problems.push(`scope.root "${root}" resolves to ${r}, not to ${real(collected)}: the assessed root is not the sealed folder`);
      }
    }
  }
  return { ok: problems.length === 0, problems, notes };
}

/** The sealed parts of one entry (a check or an inventory query): a valid name of this id, a regular file, the hash and the line count of the manifest. */
function partProblems({ collected, id, e, listed }) {
  const problems = [];
  for (const p of e.parts ?? []) {
    if (typeof p.name !== "string" || !PART_FILE.test(p.name) || !p.name.startsWith(`${id}.`)) { problems.push(`${id}: ${JSON.stringify(p.name)} is not a valid part name (<check>.NNN.jsonl of this check)`); continue; }
    listed.add(p.name);
    const f = join(collected, p.name);
    let buf;
    try { buf = readRegular(f); } catch (x) { problems.push(x.code === "ENOENT" ? `${p.name}: sealed part is missing` : `${p.name}: a sealed part must be a regular file, not a symbolic link, hard link or folder`); continue; }
    if (sha256(buf) !== p.sha256) problems.push(`${p.name}: hash differs from the manifest (the part was edited after collection)`);
    else if (buf.toString("utf8").split("\n").length - 1 !== p.lines) problems.push(`${p.name}: line count differs from the manifest`);
  }
  return problems;
}

/** The sealed inventory against the shipped inventory.json: every query present, its hash, its parts, its counts and its scope. */
function inventoryProblems({ collected, catalog, run, inv, listed }) {
  const p = [];
  const shipped = catalog.inventory;
  if (!shipped) return ["the manifest seals an inventory but the shipped catalog has none"];
  if (inv.schema !== "waf-inventory/1") p.push("inventory: unknown schema");
  if (stableStringify(inv.limits) !== stableStringify(shipped.limits)) p.push("inventory: the limits recorded differ from the shipped inventory.json");
  const s = run?.scope;
  if (s && (inv.scopeComplete !== s.complete || inv.visibleSubscriptions !== s.visible || inv.expectedSubscriptions !== s.expected)) p.push("inventory: the scope recorded differs from run.json");
  for (const id of Object.keys(inv.entries ?? {})) if (!shipped.queries.some((q) => q.id === id)) p.push(`${id}: not in the shipped inventory`);
  for (const q of shipped.queries) {
    const e = inv.entries?.[q.id];
    if (!e) { p.push(`${q.id}: the inventory query is missing from the manifest (an entry was removed)`); continue; }
    if (e.querySha256 !== inventoryQuerySha(q)) p.push(`${q.id}: query hash differs from the shipped inventory (the query changed after collection)`);
    p.push(...partProblems({ collected, id: q.id, e, listed }));
    const n = sumLines(e);
    const has = (e.parts ?? []).length > 0;
    if ((e.parts ?? []).length > shipped.limits.maxParts) p.push(`${q.id}: more parts than the ceiling of ${shipped.limits.maxParts}`);
    if (e.state === "ok" || e.state === "truncated") {
      if (!has || e.rows !== n || e.rows > shipped.limits.maxRows) p.push(`${q.id}: rows (${e.rows}) does not equal the lines of its parts (${n}) or passes the ceiling of ${shipped.limits.maxRows}`);
      if ((e.state === "truncated") !== (e.truncated === true)) p.push(`${q.id}: state ${e.state} and the truncated flag disagree`);
    } else if (e.state !== "not-verified" || has) p.push(`${q.id}: state ${e.state} must be ok, truncated, or not-verified without parts`);
  }
  return p;
}

/** A skipped inventory is believed only as "pillar" or "check", and only while the manifest has not covered every check of the run's pillars (a full collect always seals it). */
const skippedInventory = (manifest, catalog, run) => ["pillar", "check"].includes(manifest.inventoryOmitted) && catalog.checks.some((c) => (run.pillars ?? PILLARS).includes(c.pillar) && !manifest.checks?.[c.id]);

/** The consent is tied to run.json and the manifest the way runSha ties run.json: a fixtures run holds no consent, a production run must. */
function consentBinding({ runDir, run, manifest }) {
  const p = [];
  const hasFile = existsSync(join(runDir, "consent.json"));
  if (manifest.fixtures !== run.fixtures) p.push(`the manifest says fixtures=${manifest.fixtures} and run.json says fixtures=${run.fixtures}`);
  if (run.fixtures === true) {
    p.push(...runPlanProblems(run));
    if (hasFile) p.push("this is a fixtures run but the folder holds a consent.json: fixtures and production never mix");
    if (manifest.consent) p.push("this is a fixtures run but the manifest records a consent");
    if ((manifest.stagesSkipped ?? []).length || (run.stagesSkipped ?? []).length) p.push("a fixtures run has no skipped stages");
    return p;
  }
  const rc = readConsent(runDir, run.runId);
  p.push(...runConsentProblems({ run, rc }));
  if (rc.consent && manifest.consent?.sha256 !== rc.sha256) p.push("consent.json differs from the one sealed in the manifest (it was edited after collect, or the manifest has no consent hash)");
  if (rc.consent && stableStringify(manifest.stagesSkipped ?? []) !== stableStringify(rc.consent.acks?.previousStage?.stagesSkipped ?? [])) p.push("the manifest's skipped stages differ from the consent's");
  return p;
}

export function runPlanProblems(run) {
  const p = [];
  if (run.schema !== "waf-run/1") p.push("run.json schema must be waf-run/1");
  const ids = run.pillars;
  if (!Array.isArray(ids) || !ids.length || ids.some((id) => !PILLARS.includes(id)) || new Set(ids).size !== ids.length) {
    p.push("run.json pillars must be a non-empty list of distinct catalog pillars");
  }
  return p;
}

/**
 * run.json against consent.json: the consent is valid and is the one sealed in run.json, and the scope, stage, redaction, budget and skipped
 * stages of run.json are the consent's. collect and reverify call this BEFORE any query, so an edited run.json never reaches Azure.
 * @param {{run: object, rc: {consent: object|null, sha256: string|null, problems: string[]}}} o
 */
export function runConsentProblems({ run, rc }) {
  const p = runPlanProblems(run);
  for (const m of rc.problems) p.push(`consent.json: ${m}`);
  if (!rc.consent) return p;
  if (run.consent?.textSha256 !== rc.consent.textSha256) p.push("run.json consent.textSha256 differs from the consent text hash");
  if (run.consent?.stage !== rc.consent.stage) p.push("run.json consent.stage differs from the consent stage");
  if (run.consent?.sha256 !== rc.sha256) p.push("consent.json differs from the one sealed in run.json (it was edited after plan, or run.json has no consent hash)");
  if (stableStringify(pick(run.scope)) !== stableStringify(pick(rc.consent.scope))) p.push("run.json scope differs from the scope of consent.json: the scope must come from the consent");
  if (run.stage !== rc.consent.stage) p.push(`run.json stage ${JSON.stringify(run.stage)} differs from the consent's ${JSON.stringify(rc.consent.stage)}`);
  if (run.redact !== rc.consent.redact) p.push("run.json redact differs from the consent's");
  if (run.queryBudget !== rc.consent.queryBudget) p.push("run.json queryBudget differs from the consent's");
  if (stableStringify(run.stagesSkipped ?? []) !== stableStringify(rc.consent.acks?.previousStage?.stagesSkipped ?? [])) p.push("run.json stagesSkipped differs from the consent's: a skipped stage cannot be hidden");
  return p;
}

/** summary/<pillar>.md is what the model reads: each file must carry the hash the manifest sealed AND equal what collect writes from the sealed data (two independent rules). */
function summaryProblems({ runDir, catalog, manifest }) {
  const p = [];
  const dir = join(runDir, "collected", "summary");
  const sums = manifest.summaries && typeof manifest.summaries === "object" ? manifest.summaries : {};
  const present = existsSync(dir) ? readdirSync(dir).filter((f) => /^[a-z]+\.md$/.test(f)).map((f) => f.slice(0, -3)) : [];
  for (const pillar of present) if (!(pillar in sums)) p.push(`summary/${pillar}.md is not sealed in the manifest (a summary that collect did not write)`);
  for (const [pillar, hash] of Object.entries(sums)) {
    if (!PILLARS.includes(pillar)) { p.push(`the manifest seals a summary for ${JSON.stringify(pillar)}, which is not a pillar`); continue; }
    const f = join(dir, `${pillar}.md`);
    let buf;
    try { buf = readRegular(f); } catch (x) { p.push(x.code === "ENOENT" ? `summary/${pillar}.md is sealed in the manifest but missing` : `summary/${pillar}.md must be a regular file`); continue; }
    if (sha256(buf) !== hash) { p.push(`summary/${pillar}.md differs from the hash sealed in the manifest (it was edited after collect)`); continue; }
    try {
      const want = summaryTexts({ runDir, catalog, manifest, pillars: [pillar] }).get(pillar);
      if (want !== buf.toString("utf8")) p.push(`summary/${pillar}.md is not what collect writes from the sealed data (edited together with its hash, or from other data)`);
    } catch (e) { p.push(`summary/${pillar}.md cannot be regenerated from the sealed data (${e.message})`); }
  }
  return p;
}

// Coverage is optional until generated. Compare both outputs against the same
// snapshot without changing the read-only collection or trusting reported counts.
function coverageProblems({ runDir, catalog, manifest, run }) {
  const json = join(runDir, "coverage.json");
  const md = join(runDir, "coverage.md");
  try {
    const files = [json, md].map((path) => lstatSync(path, { throwIfNoEntry: false }));
    if (!files.some(Boolean)) return [];
    if (!files[0]?.isFile()) return ["coverage.json is missing or not a regular file"];
    if (!files[1]?.isFile()) return ["coverage.md is missing or not a regular file"];
    const bytes = readRegular(json);
    const lang = JSON.parse(bytes.toString("utf8"))?.lang;
    if (lang !== "en" && lang !== "pt-BR") return ["coverage.json has an invalid language"];
    const { answers, error } = readAnswers(runDir, catalog);
    if (error) return [error];
    const { cov } = buildCoverage({ catalog, manifest, answers, pillars: run.pillars, runId: run.runId, lang });
    const problems = [];
    if (!bytes.equals(Buffer.from(`${JSON.stringify(cov, null, 2)}\n`))) problems.push("coverage.json differs from regenerated coverage");
    if (!readRegular(md).equals(Buffer.from(coverageMarkdown(cov, lang)))) problems.push("coverage.md differs from regenerated coverage");
    return problems;
  } catch (e) {
    return [`cannot verify coverage.json and coverage.md (${e.message})`];
  }
}
