// Mutation check of the rules that PR 2+3 added (the diagram generator and its checks, `waf.mjs topology`, the pt-BR texts, the framework
// files). Same style as test/mutants.mjs and, like it, NOT a *.test.mjs file, so `npm test` never runs it: `node test/mutants-pr23.mjs [id ...]`.
// Each mutant turns ONE rule off in the source, runs the test files that must notice, and restores the source. A mutant that SURVIVES is listed
// with the SECOND, independent rule that still stops the attack, or is a gap to fix. Slow on purpose; never in CI; the source is restored even
// when interrupted. Only mutants of the NEW rules are here: the controls of PR 1a and 1b are in test/mutants.mjs.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const WAF = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIA = join(WAF, "..", "architecture-diagram");
const W = (f) => ["waf", join("scripts", "lib", f)];
const D = (f) => ["dia", join("scripts", "lib", f)];
const ROOT = { waf: WAF, dia: DIA };
/** [id, [root, file], from, to, test files, second rule when it is expected to survive] */
export const MUTANTS = [
  ["D01 a topology may carry coordinates (unknown node fields accepted)", D("topology.mjs"), 'for (const k of Object.keys(n)) if (!NODE.has(k)) p.push(', "for (const k of Object.keys(n)) if (false) p.push(", ["topology.test.mjs"]],
  ["D02 a duplicate node id is accepted", D("topology.mjs"), "else if (ids.has(n.id)) p.push(", "else if (false) p.push(", ["topology.test.mjs"]],
  ["D03 an edge to a missing node is accepted", D("topology.mjs"), "if (!byId.has(e.to)) p.push(", "if (false) p.push(", ["topology.test.mjs"]],
  ["D04 the node cap is 120", D("build.mjs"), "export const NODE_CAP = 80;", "export const NODE_CAP = 120;", ["build.test.mjs"]],
  ["D05 ids are not a hash of the node id", D("build.mjs"), "const h10 = (s) => sha(s).slice(0, 10);", "const h10 = (s) => String(Math.random()).slice(2, 12);", ["build.test.mjs"]],
  ["D06 children keep the order of the input", D("build.mjs"), "for (const a of kids.values()) a.sort(byLabel);", "", ["build.test.mjs"], "EQUIVALENT: every page builder sorts its own nodes, groups and leaves again (byLabel); the order of prep().kids only feeds counts and ancestors"],
  ["D07 a '+N more' node does not carry the omitted count", D("build.mjs"), 'attrs: { kind: "more", omitted: String(count), scope }', 'attrs: { kind: "more", omitted: "0", scope }', ["build.test.mjs"]],
  ["D08 a low-contrast theme is accepted by build", D("build.mjs"), "if (tp.length) throw", "if (false) throw", ["theme.test.mjs"]],
  ["D09 an unknown kind gets a guessed icon", D("icons.mjs"), "Object.hasOwn(ICONS, k) ? ICONS[k] : null;", 'Object.hasOwn(ICONS, k) ? ICONS[k] : "img/lib/azure2/general/Subscriptions.svg";', ["build.test.mjs", "icons.test.mjs"]],
  ["D10 check: the node cap is not enforced", D("check.mjs"), "if (nodes > NODE_CAP) p.push(", "if (false) p.push(", ["check.test.mjs"]],
  ["D11 check: the secret scanner is not applied", D("check.mjs"), "if (found.length) p.push(", "if (false) p.push(", ["check.test.mjs"]],
  ["D12 check: ARM ids and GUIDs are accepted without the flag", D("check.mjs"), "if (!armIds) p.push(", "if (false) p.push(", ["check.test.mjs", "cli.test.mjs"]],
  ["D13 check: colors outside the palette are accepted", D("check.mjs"), "if (h && PALETTE.has(h)) continue;", "continue;", ["check.test.mjs"]],
  ["D14 check: external images are accepted", D("check.mjs"), "if (/^(https?:|data:|\\/\\/|file:)/i.test(style.image))", "if (false)", ["check.test.mjs"], "the closed icon map: any path outside it is refused as 'not in the closed map' (the message differs, so the test still notices)"],
  ["D15 check: low contrast is accepted", D("check.mjs"), "if (r < 4.5) p.push(`${c.id}: text color", "if (false) p.push(`${c.id}: text color", ["check.test.mjs"]],
  ["D16 check: the 10 px grid is not enforced", D("check.mjs"), "if (Number(g.attrs[k] ?? 0) % 10 !== 0) p.push(", "if (false) p.push(", ["check.test.mjs"]],
  ["D17 check: an edited file passes the hash rule", D("check.mjs"), "if (!edited && !untouched(text)) p.push(", "if (false) p.push(", ["check.test.mjs", "cli.test.mjs"]],
  ["D18 check: a self-closing edge is accepted", D("check.mjs"), 'if (c.cell.selfClosing || !g || g.attrs.relative !== "1") p.push(', "if (false) p.push(", ["check.test.mjs"]],
  ["D19 build overwrites an edited file", ["dia", "scripts/diagram.mjs"], "if (existsSync(out) && !args.force && !untouched(readFileSync(out, \"utf8\"))) {", "if (false) {", ["cli.test.mjs"]],
  ["D20 severity badges drawn when the hash differs", ["dia", "scripts/diagram.mjs"], "if (sum.assessmentSha256 !== sha(bytes)) return no(", "if (false) return no(", ["cli.test.mjs"], "waf.mjs topology puts no severity badge in the topology unless the summary matches assessment.json (W03)"],
  ["D21 a summary without both files draws badges", ["dia", "scripts/diagram.mjs"], 'if (!s || !a) return no("both --severity-summary and --assessment are needed");', "", ["cli.test.mjs"], "the next two existsSync checks refuse a missing file (the message differs, the badges are still not drawn)"],
  ["W01 topology runs without seal-check", ["waf", "scripts/waf.mjs"], "const sc = sealCheck({ runDir, catalog });\n  if (!sc.ok) {", "const sc = { ok: true };\n  if (!sc.ok) {", ["topology.test.mjs", "pipeline-ptbr.test.mjs"]],
  ["W02 a stale topology.json is kept when the data is not trusted", ["waf", "scripts/waf.mjs"], "removeEntry(file, { force: true }); // a topology of data that is not trusted is never left behind", "", ["topology.test.mjs"], "the removal at the start of cmdTopology (W22) and the one of main (W22b) run before seal-check, so a stale file is gone anyway"],
  ["W03 severity badges from a summary whose hash differs", W("topology.mjs"), "if (sum?.assessmentSha256 !== sha256(buf)) return", "if (false) return", ["pipeline-ptbr.test.mjs"], "diagram.mjs build compares the same hash again (D20)"],
  ["W04 severity badges from a summary of another run", W("topology.mjs"), "if (sum?.runId !== run.runId) return", "if (false) return", ["pipeline-ptbr.test.mjs"], "the summary of another run records another assessment hash (W03)"],
  ["W05 a GUID name is used as a label", W("topology.mjs"), "const label = GUID.test(raw) ?", "const label = false ?", ["topology.test.mjs"]],
  ["W06 strict mode shows the management group", W("topology.mjs"), "label: !strict && !GUID.test(mgRaw) ? String(mgRaw).slice(0, 60) : T.mg", "label: String(mgRaw)", ["topology.test.mjs"]],
  ["W07 strict mode reads the real subscription ids of run.json", W("topology.mjs"), "if (!strict) {\n    for (const id of scope.subscriptions", "if (true) {\n    for (const id of scope.subscriptions", ["topology.test.mjs"]],
  ["W08 the resource cap is off", W("topology.mjs"), "ranked.slice(0, MAX_RESOURCE_NODES)", "ranked", ["topology.test.mjs"]],
  ["W09 extension resources are not folded into their parent", W("topology.mjs"), "return { path: `/providers/${parts[0]}`", "return { path: `/providers/${tail}`", ["topology.test.mjs"]],
  ["W10 the statements of what is not covered are dropped", W("topology.mjs"), "const notCovered = [NC.offenders, NC.inventory, NC.relations, NC.counts];", "const notCovered = [];", ["topology.test.mjs"]],
  ["W11 a Portuguese finding carries the English doesNotProve", W("reports.mjs"), "doesNotProve: t.doesNotProve, join:", "doesNotProve: c.doesNotProve, join:", ["ptbr.test.mjs"]],
  ["W12 the not-verified list of coverage is empty", W("reports.mjs"), "cov.notVerified.push(entry);", "", ["ptbr.test.mjs", "pipeline-ptbr.test.mjs"]],
  ["W13 the question of an open item is dropped", W("reports.mjs"), "entry.question = q.text?.[lang] ?? q.text?.en; }", "entry.question = null; }", ["ptbr.test.mjs", "pipeline-ptbr.test.mjs"]],
  ["W14 the list of WAF ids has an id that does not exist", ["waf", "catalog/azure-waf-controls.json"], '["SE:01",', '["SE:99","SE:01",', ["framework.test.mjs"]],
  ["W15 the scope file does not register azure-waf", ["waf", "references/scope.azure-waf.pt-BR.json"], '"id": "azure-waf",', '"id": "azure-waf-x",', ["framework.test.mjs"]],
  ["D22 a real node that lost children is drawn as a '+N more' cell", D("build.mjs"), "if (t.isMore) cell = moreCell(", "if (t.more) cell = moreCell(", ["review.test.mjs"], "EQUIVALENT after the fix: only the pseudo-child carries `more` (a real node carries `lost`), so both conditions pick the same cells; the old bug is covered by the tests, which fail on commit 79342c7"],
  ["D23 text from data is not escaped for HTML", D("build.mjs"), 'const html = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");', "const html = (s) => String(s);", ["review.test.mjs"], "check refuses the markup that results (D24)"],
  ["D24 check accepts markup in label, value and tooltip", D("check.mjs"), "if (hasMarkup(lv[key])) p.push(", "if (false) p.push(", ["review.test.mjs"], "the generator escapes the text before it is written (D23)"],
  ["D25 check validates only the wrapper of a UserObject", D("check.mjs"), "for (const lv of c.levels) {", "for (const lv of c.levels.slice(0, 1)) {", ["review.test.mjs"]],
  ["D26 the run id of the severity summary is not compared", ["dia", "scripts/diagram.mjs"], "if (topoRun !== undefined && sum.runId !== topoRun) return", "if (false) return", ["review.test.mjs"]],
  ["D27 the counts of the severity summary are not compared", ["dia", "scripts/diagram.mjs"], "if (SEVERITIES.some((k) => sum.counts?.[k] !== recount[k])) return no(", "if (false) return no(", ["review.test.mjs"]],
  ["D28 a badge the counts do not support is drawn", D("build.mjs"), "counts[b.severity] > 0 && b.count <= counts[b.severity]", "true", ["review.test.mjs"]],
  ["D29 the icon map has a prototype", D("icons.mjs"), "Object.assign(Object.create(null), {", "Object.assign({}, {", ["review.test.mjs"], "iconFor reads own properties only (D30)"],
  ["D30 iconFor reads inherited properties", D("icons.mjs"), "Object.hasOwn(ICONS, k) ? ICONS[k] : null", "ICONS[k] ?? null", ["review.test.mjs"], "the map has a null prototype (D29)"],
  ["W17 coverage and questionnaire read data without seal-check", ["waf", "scripts/waf.mjs"], "if (gate && !sealGate(gate.cmd, runDir, catalog, gate.outputs)) return null;", "", ["review-pr23.test.mjs"]],
  ["W18 map reads data without seal-check", ["waf", "scripts/waf.mjs"], 'if (!sealGate("map", runDir, loadCatalog(), ["map.json"])) return;', "", ["review-pr23.test.mjs"]],
  ["W19 status does not run seal-check", ["waf", "scripts/waf.mjs"], 'const seal = hasManifest ? sealCheck({ runDir: s.runDir, catalog: s.catalog }) : { ok: false, problems: ["collected/manifest.json is missing"] };', "const seal = { ok: true, problems: [] };", ["review-pr23.test.mjs"]],
  ["W20 a refused gate leaves the old output", ["waf", "scripts/waf.mjs"], "for (const f of outputs) removeEntry(join(runDir, f), { force: true });", "", ["review-pr23.test.mjs"]],
  ["W21 topology does not compare the counts of the summary", W("topology.mjs"), 'if (SEVERITIES.some((k) => sum.counts?.[k] !== recount[k])) return { used: false, reason: "severity-summary.json counts', 'if (false) return { used: false, reason: "severity-summary.json counts', ["review-pr23.test.mjs"]],
  ["W22 topology does not remove the old file before it validates its flags", ["waf", "scripts/waf.mjs"], 'removeEntry(file, { force: true }); // before anything is validated', "// ", ["review-pr23.test.mjs"], "main removes the old file before it parses any flag (W22b)"],
  ["W22b main does not remove the old topology.json before parsing flags", ["waf", "scripts/waf.mjs"], 'for (const f of targets) removeEntry(join(dir, f), { force: true });', "try { void 0; }", ["review-pr23.test.mjs"], "cmdTopology removes it before it validates --lang, --title and --levels (W22); an unknown flag is the case only this rule covers, and the test notices it, so this should be killed"],
  ["W23 labels are not cut at 60 characters", W("topology.mjs"), "label: fit(label), parent:", "label, parent:", ["review-pr23.test.mjs"]],
  ["D31 check accepts placeholders", D("check.mjs"), 'else if (l === "placeholders") out.push(', "else if (false) out.push(", ["review2.test.mjs"]],
  ["D32 check does not look for markup in every attribute", D("check.mjs"), 'for (const d of root.children.filter((c) => c.name === "diagram")) walk(d,', 'for (const d of []) walk(d,', ["review2.test.mjs"]],
  ["D33 check accepts a second inner cell in a UserObject", D("check.mjs"), "if (c.children.length !== 1) p.push(", "if (false) p.push(", ["review2.test.mjs"]],
  ["D34 check accepts event handler attributes", D("check.mjs"), "if (/^on[a-z]/.test(l)) out.push(", "if (false) out.push(", ["review2.test.mjs"]],
  ["D35 check accepts a known attribute name in another case", D("check.mjs"), "else if (KNOWN.has(l) && k !== l) out.push(", "else if (false) out.push(", ["review2.test.mjs"]],
  ["D36 check accepts a style key written twice", D("check.mjs"), "for (const k of new Set(keys.filter((x, i) => keys.indexOf(x) !== i)))", "for (const k of [])", ["review2.test.mjs"]],
  ["D37 the page name is not escaped for HTML", D("build.mjs"), 'name="${esc(html(page.name))}"', 'name="${esc(page.name)}"', ["review2.test.mjs"], "check refuses markup in the page name (D32)"],
  ["W24 status passes when the manifest is missing", ["waf", "scripts/waf.mjs"], ': { ok: false, problems: ["collected/manifest.json is missing"] };', ': { ok: true, problems: [] };', ["review2-pr23.test.mjs"]],
  ["W25 the seal gate passes when the manifest is missing", ["waf", "scripts/waf.mjs"], ': { ok: false, problems: ["collected/manifest.json is missing: nothing is sealed (run collect first, or the collected folder was removed)"] };\n  if (r.ok) return true;', ': { ok: true, problems: [] };\n  if (r.ok) return true;', ["review2-pr23.test.mjs"]],
  ["W16 a check has no Portuguese twin", ["waf", "catalog/pt-BR.json"], '"SE-GOV-001": {', '"SE-GOV-0X1": {', ["ptbr.test.mjs"]],
];

const filter = process.argv.slice(2);
const results = [];
const originals = new Map();
const restore = () => { for (const [f, t] of originals) writeFileSync(f, t); originals.clear(); };
process.on("SIGINT", () => { restore(); process.exit(130); });
process.on("exit", restore);
for (const [id, [root, file], from, to, tests, second] of MUTANTS) {
  if (filter.length && !filter.some((x) => id.startsWith(x))) continue;
  const f = join(ROOT[root], file);
  const src = readFileSync(f, "utf8");
  const n = src.split(from).length - 1;
  if (n !== 1) { results.push({ id, status: `BAD PATCH (${n} matches)` }); console.log(`BAD PATCH (${n}) ${id}`); continue; }
  originals.set(f, src);
  writeFileSync(f, src.replace(from, () => to));
  const dir = root === "waf" ? WAF : DIA;
  const r = spawnSync(process.execPath, ["--test", ...tests.map((t) => join(dir, "test", t))], { encoding: "utf8" });
  restore();
  results.push({ id, status: r.status === 0 ? "SURVIVED" : "killed", second });
  console.log(`${results.at(-1).status.padEnd(9)} ${id}${r.status === 0 && second ? `  (second rule: ${second})` : ""}`);
}
const bad = results.filter((r) => r.status.startsWith("BAD"));
const surv = results.filter((r) => r.status === "SURVIVED");
console.log(`\n${results.length} mutants: ${results.filter((r) => r.status === "killed").length} killed, ${surv.length} survived, ${bad.length} bad patches`);
console.log(`survivors without a named second rule: ${surv.filter((r) => !r.second).map((r) => r.id).join(", ") || "none"}`);
process.exitCode = bad.length || surv.some((r) => !r.second) ? 1 : 0;
