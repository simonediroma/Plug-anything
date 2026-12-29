#!/usr/bin/env node
// diagram.mjs: editable draw.io architecture diagrams from a topology JSON (OpenSpec change add-azure-waf-review-agent).
// Usage: node scripts/diagram.mjs build|check ... Exit codes: 0 success, 1 a rule or a refusal, 2 usage error.
// No dependency, no network, no shell. The only file it writes is the --out file (and an export next to it when the draw.io CLI exists).
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { buildDiagram, untouched } from "./lib/build.mjs";
import { checkDiagram } from "./lib/check.mjs";
import { LANGS } from "./lib/i18n.mjs";
import { validateTopology } from "./lib/topology.mjs";

const VERSION = "0.1.0";
const HELP = `diagram.mjs ${VERSION}: editable draw.io architecture diagrams from a topology (deterministic layout, the design system of the project)

Commands:
  build  --topology <file.json> --out <file.drawio> [--lang en|pt-BR] [--severity-summary <file> --assessment <file>] [--arm-ids] [--force] [--export svg|png]
         builds one page per view (L0 landscape, L1 per subscription, L2 network, L3 by attribute) with at most 80 nodes and 120 edges per page.
         Refuses to overwrite a file that was edited after generation unless --force (ask the user first).
         Severity badges are drawn only when --severity-summary and --assessment are both given and the summary's assessmentSha256 equals
         the SHA-256 of that assessment.json (the summary is written by "waf.mjs cap-check" only when it passes).
         ARM ids go into tooltips only with --arm-ids (default: none).
  check  <file.drawio> [--arm-ids] [--edited]
         validates a file without draw.io: well-formed XML, unique ids, expanded edges, caps, labels of at most 60 characters, no secret,
         no ARM id (unless --arm-ids), palette, fonts, icons, contrast, the 10 px grid and the content hash (--edited: the file was changed by hand).
Options: --help, --version
Exit codes: 0 success, 1 a rule failed or a refusal, 2 usage error.`;

class Usage extends Error {}
const FLAGS = {
  build: { value: ["topology", "out", "lang", "severity-summary", "assessment", "export"], bool: ["force", "arm-ids"] },
  check: { value: ["file"], bool: ["arm-ids", "edited"] },
};
function parse(argv) {
  const cmd = argv[0];
  const spec = FLAGS[cmd];
  const args = { _: [] };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { args._.push(a); continue; }
    const k = a.slice(2);
    if (spec.bool.includes(k)) args[k] = true;
    else if (spec.value.includes(k)) { const v = argv[++i]; if (v === undefined || v.startsWith("--")) throw new Usage(`--${k} needs a value`); args[k] = v; }
    else throw new Usage(`unknown option --${k} for ${cmd}`);
  }
  return args;
}

const sha = (b) => createHash("sha256").update(b).digest("hex");
function readJson(file, what) {
  let text;
  try { text = readFileSync(file, "utf8"); } catch (e) { throw new Usage(`cannot read ${what} ${file}: ${e.code ?? e.message}`); }
  try { return JSON.parse(text.replace(/^﻿/, "")); } catch (e) { throw new Usage(`${what} ${file} is not valid JSON: ${e.message}`); }
}

const SEVERITIES = ["Critical", "High", "Medium", "Low", "Info"];
/**
 * Whether the severity source may be used, and exactly what was checked: both files given and readable; the summary's assessmentSha256 equals the
 * SHA-256 of assessment.json; its run id equals the run id of the topology (when the topology records one); its counts equal the counts of the
 * severities in assessment.json, and so does each finding it lists. A topology badge that the counts do not support is dropped by the generator.
 */
async function severitySource(args, topology) {
  const no = (reason) => ({ ok: false, reason });
  const s = args["severity-summary"], a = args.assessment;
  if (!s && !a) return no("no severity summary was given");
  if (!s || !a) return no("both --severity-summary and --assessment are needed");
  if (!existsSync(s)) return no("the severity summary file does not exist (cap-check did not pass, or has not run)");
  if (!existsSync(a)) return no("assessment.json does not exist");
  let sum, asm, bytes;
  try { sum = JSON.parse(readFileSync(s, "utf8")); } catch { return no("the severity summary cannot be read"); }
  try { bytes = readFileSync(a); asm = JSON.parse(bytes.toString("utf8")); } catch { return no("assessment.json cannot be read"); }
  if (typeof sum?.assessmentSha256 !== "string") return no("the severity summary records no assessment hash");
  if (sum.assessmentSha256 !== sha(bytes)) return no("its recorded hash differs from assessment.json (the assessment changed after cap-check, or cap-check was refused)");
  const topoRun = topology?.source?.runId;
  if (topoRun !== undefined && sum.runId !== topoRun) return no(`its run id (${JSON.stringify(sum.runId ?? null)}) is not the run id of the topology (${JSON.stringify(topoRun)})`);
  const findings = Array.isArray(asm?.findings) ? asm.findings : [];
  const recount = Object.fromEntries(SEVERITIES.map((k) => [k, findings.filter((f) => f?.severity === k).length]));
  if (SEVERITIES.some((k) => sum.counts?.[k] !== recount[k])) return no("its counts differ from the severities in assessment.json");
  if (Array.isArray(sum.findings)) {
    const by = new Map(findings.map((f) => [f?.id, f?.severity]));
    if (sum.findings.length !== findings.length || sum.findings.some((f) => by.get(f?.id) !== f?.severity)) return no("the findings it lists differ from the severities in assessment.json");
  }
  const checked = `hash of assessment.json, run id ${topoRun === undefined ? "(not checked: the topology records none)" : JSON.stringify(topoRun)}, counts per severity`;
  // A WAF assessment uses sealed evidence. Never downgrade it to the generic
  // diagram path merely because someone removed the topology source metadata.
  if (topology.source?.kind === "azure-waf-review" || asm?.scope?.root || sum.generatedAt) {
    try {
      const { buildTopology } = await import("../../azure-waf-review/scripts/lib/topology.mjs");
      const { loadCatalog } = await import("../../azure-waf-review/scripts/lib/catalog.mjs");
      const { sealCheck } = await import("../../azure-waf-review/scripts/lib/seal.mjs");
      const { readRegular } = await import("../../azure-waf-review/scripts/lib/util.mjs");
      const runDir = dirname(resolve(a));
      if (resolve(a) !== join(runDir, "assessment.json") || resolve(s) !== join(runDir, "severity-summary.json")) return no("the assessment and summary must belong to the same WAF run");
      const catalog = loadCatalog();
      if (!sealCheck({ runDir, catalog, requireAssessment: true, assessmentText: bytes }).ok) return no("the WAF run failed seal-check");
      const run = JSON.parse(readRegular(join(runDir, "run.json")).toString("utf8"));
      const expected = buildTopology({ runDir, run, catalog, lang: topology.source?.lang, mode: topology.source?.mode });
      if (!expected.source.severity.used || JSON.stringify(expected.nodes) !== JSON.stringify(topology.nodes)) return no("node badges or node identities differ from the sealed evidence");
      return { ok: true, counts: recount, note: `severity badges drawn: severity totals match assessment.json (${checked}); node badges match the cited evidence` };
    } catch {
      return no("the WAF engine could not verify the node badges");
    }
  }
  return { ok: true, counts: recount, note: `severity badges drawn: severity totals match assessment.json (${checked}); per-node badges are not verified individually (topology.json is not sealed)` };
}

function findDrawio() {
  const candidates = [];
  if (process.env.DRAWIO_BIN) candidates.push(process.env.DRAWIO_BIN);
  candidates.push("drawio", "draw.io");
  if (process.platform === "darwin") candidates.push("/Applications/draw.io.app/Contents/MacOS/draw.io");
  if (process.platform === "win32") {
    if (process.env.ProgramFiles) candidates.push(join(process.env.ProgramFiles, "draw.io", "draw.io.exe"));
    if (process.env.LOCALAPPDATA) candidates.push(join(process.env.LOCALAPPDATA, "Programs", "draw.io", "draw.io.exe"));
  }
  for (const c of candidates) {
    if (c.includes("/") || c.includes("\\")) { if (existsSync(c)) return c; continue; }
    const r = spawnSync(process.platform === "win32" ? "where" : "which", [c], { encoding: "utf8" });
    if (r.status === 0 && r.stdout.trim()) return r.stdout.trim().split(/\r?\n/)[0];
  }
  return null;
}

function exportFile(file, format) {
  const bin = findDrawio();
  if (!bin) return `export skipped: the draw.io desktop CLI was not found (install the desktop app or set DRAWIO_BIN); the .drawio file is complete`;
  const out = file.replace(/\.drawio$/, `.${format}`);
  const args = ["-x", "-f", format, ...(format === "png" ? ["-s", "2"] : ["-e"]), "-o", out, file];
  const headless = process.platform === "linux" && !process.env.DISPLAY;
  const r = headless ? spawnSync("xvfb-run", ["-a", bin, ...args, "--no-sandbox"], { encoding: "utf8" }) : spawnSync(bin, [...args, ...(process.platform === "linux" ? ["--no-sandbox"] : [])], { encoding: "utf8" });
  return r.status === 0 && existsSync(out) ? `exported ${out}` : `export failed (${(r.stderr || r.error?.message || "unknown").trim().split("\n").slice(-1)[0]}); the .drawio file is complete`;
}

async function cmdBuild(args) {
  if (!args.topology) throw new Usage("build needs --topology <file.json>");
  if (!args.out) throw new Usage("build needs --out <file.drawio>");
  if (args.lang !== undefined && !LANGS.includes(args.lang)) throw new Usage(`--lang is one of ${LANGS.join(", ")}`);
  if (args.export !== undefined && !["svg", "png"].includes(args.export)) throw new Usage("--export is svg or png");
  const topology = readJson(resolve(args.topology), "topology");
  const problems = validateTopology(topology);
  if (problems.length) { console.error(`The topology is invalid (${problems.length}):\n${problems.map((m) => `  - ${m}`).join("\n")}`); process.exitCode = 1; return; }
  const out = resolve(args.out);
  if (existsSync(out) && !args.force && !untouched(readFileSync(out, "utf8"))) {
    console.error(`Refused: ${out} exists and was edited after generation (or is not a diagram this skill generated). Building would overwrite those edits. Ask the user; only with their agreement run again with --force.`);
    process.exitCode = 1;
    return;
  }
  if (topology.source?.kind === "azure-waf-review" && topology.source.redact !== "strict") {
    console.warn("Internal use only. Sharing a WAF diagram outside the team requires a new run with --redact strict.");
  }
  const sev = await severitySource(args, topology);
  const r = buildDiagram(topology, { lang: args.lang ?? "en", severity: sev.ok ? { counts: sev.counts, note: sev.note } : false, severityReason: sev.reason, armIds: Boolean(args["arm-ids"]) });
  const bad = checkDiagram(r.xml, { armIds: Boolean(args["arm-ids"]) });
  if (bad.length) { console.error(`The generated file fails its own check (${bad.length}); nothing was written:\n${bad.slice(0, 20).map((m) => `  - ${m}`).join("\n")}`); process.exitCode = 1; return; }
  mkdirSync(dirname(out), { recursive: true });
  const tmp = `${out}.tmp-${randomBytes(6).toString("hex")}`;
  writeFileSync(tmp, r.xml, { flag: "wx" });
  renameSync(tmp, out);
  console.log(`Wrote ${args.out}: ${r.pages.length} page(s)`);
  for (const pg of r.pages) console.log(`  ${pg.name}: ${pg.nodes} node(s), ${pg.edges} edge(s)`);
  for (const n of r.notes) console.log(n);
  if (args.export) console.log(exportFile(out, args.export));
}

function cmdCheck(args) {
  const file = args.file ?? args._[0];
  if (!file) throw new Usage("check needs a file: check <file.drawio>");
  let text;
  try { text = readFileSync(resolve(file), "utf8"); } catch (e) { throw new Usage(`cannot read ${file}: ${e.code ?? e.message}`); }
  const p = checkDiagram(text, { armIds: Boolean(args["arm-ids"]), edited: Boolean(args.edited) });
  if (p.length) { console.log(`check FAILED (${p.length}):\n${p.slice(0, 50).map((m) => `  - ${m}`).join("\n")}${p.length > 50 ? `\n  ... and ${p.length - 50} more` : ""}`); process.exitCode = 1; return; }
  console.log("check passed: well-formed, unique ids, expanded edges, caps, labels, no secret, no ARM id, palette, fonts, icons, contrast, grid" + (args.edited ? "" : ", content hash"));
}

function main() {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  if (!cmd || cmd === "--help" || cmd === "-h" || cmd === "help") { console.log(HELP); return; }
  if (cmd === "--version") { console.log(VERSION); return; }
  if (!FLAGS[cmd]) throw new Usage(`unknown command "${cmd}". Run with --help.`);
  const args = parse(argv);
  if (cmd === "build") return cmdBuild(args);
  return cmdCheck(args);
}

try { await main(); } catch (e) {
  if (e instanceof Usage) { console.error(`Usage error: ${e.message}`); process.exitCode = 2; }
  else { console.error(`Error: ${e.message}`); process.exitCode = 1; }
}
