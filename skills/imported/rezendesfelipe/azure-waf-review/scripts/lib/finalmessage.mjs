// The final message of the azure-waf-reviewer agent (spec "Final report of the agent", task 4.9). It is built HERE, by code, from files:
// the agent copies the block as it is and never retypes a number. It holds fixed words, numbers, booleans, a validated run id and quoted paths;
// no name, tag, resource id or other string of the tenant (status --json already carries none), so there is nothing a hostile tag could reach.
import { existsSync, lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";

const SEV = ["Critical", "High", "Medium", "Low", "Info"];
const CONF = ["verified", "corroborated", "reported", "unverified"];
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,59}\.drawio$/;
const pairs = (obj, keys) => keys.map((k) => `${k}=${obj[k] ?? 0}`).join(" ");

/** The .drawio files of the run (plain regular files with plain names), as run-relative paths. */
export function drawioFiles(runDir, runId) {
  const dir = join(runDir, "diagram");
  if (!existsSync(dir)) return [];
  const out = [];
  for (const n of readdirSync(dir).sort()) {
    if (!NAME.test(n)) continue;
    try { if (lstatSync(join(dir, n)).isFile()) out.push(`waf-review/${runId}/diagram/${n}`); } catch { /* gone: skipped */ }
  }
  return out;
}

/** Counters per pillar from the effective states of every catalog check of the run's pillars. */
export function pillarCounters(catalog, states, pillars) {
  const rows = {};
  for (const p of pillars) {
    const c = { checks: 0, fail: 0, pass: 0, notApplicable: 0, answered: 0, needsQuestionnaire: 0, notVerified: 0, notRun: 0 };
    for (const k of catalog.checks.filter((x) => x.pillar === p)) {
      const s = states.get(k.id)?.state ?? "not-run";
      c.checks++;
      if (s === "fail") c.fail++; else if (s === "pass") c.pass++; else if (s === "not-applicable") c.notApplicable++; else if (s === "answered") c.answered++;
      else if (s === "needs-questionnaire") c.needsQuestionnaire++; else if (s === "not-verified") c.notVerified++; else c.notRun++;
    }
    rows[p] = c;
  }
  return rows;
}

/**
 * @param {object} j the object of `status --json` (with sealChecked and sealFailures)
 * @param {{pillarRows: object, drawio: string[], waiting: number, awaiting: number, assessment: boolean, coverage: boolean}} x
 */
export function renderFinalMessage(j, x) {
  const id = j.runId;
  const na = (why) => `not available (${why})`;
  const L = [];
  L.push("azure-waf-reviewer final message. Every number below is printed by waf.mjs status from files: copy this block as it is and never retype a number.");
  L.push(`runId: ${JSON.stringify(id)}`);
  L.push(`stage: ${JSON.stringify(j.stage ?? null)}`);
  L.push(`fixtures: ${j.fixtures}`);
  L.push(`sealChecked: ${j.sealChecked}`);
  L.push(`sealFailures: ${j.sealFailures}`);
  L.push(`pillars: ${j.pillars.map((p) => `${p}=${x.pillarRows[p].checks}`).join(" ")}`);
  for (const p of j.pillars) L.push(`pillar.${p}: ${Object.entries(x.pillarRows[p]).filter(([k]) => k !== "checks").map(([k, n]) => `${k}=${n}`).join(" ")}`);
  L.push(`findings: ${j.findings === null ? na("assessment.json does not exist yet") : j.findings}`);
  L.push(`severity: ${j.severity ? pairs(j.severity, SEV) : na(j.severityNote ?? "cap-check has not passed")}`);
  L.push(`confidence: ${j.confidence ? pairs(j.confidence, CONF) : na("assessment.json does not exist yet")}`);
  const nv = Object.entries(j.notVerified).sort(([a], [b]) => (a < b ? -1 : 1));
  L.push(`notVerifiedByReason: ${nv.length ? nv.map(([k, n]) => `${k}=${n}`).join(" ") : "none"}`);
  L.push(`questionnaireWaiting: ${x.waiting}`);
  L.push(`reportedOnly: ${j.confidence ? j.confidence.reported : na("assessment.json does not exist yet")}`);
  L.push(`awaitingReverify: ${j.findings === null ? na("assessment.json does not exist yet") : x.awaiting}`);
  L.push(`assessment: ${x.assessment ? JSON.stringify(`waf-review/${id}/assessment.json`) : "not written"}`);
  L.push(`coverage: ${x.coverage ? JSON.stringify(`waf-review/${id}/coverage.md`) : "not written"}`);
  L.push(`report: ${j.reportRendered ? JSON.stringify(`waf-review/${id}/report/report.md`) : "not rendered"}`);
  L.push(`drawio: ${x.drawio.length ? JSON.stringify(x.drawio) : "none"}`);
  L.push(`engineVersion: ${JSON.stringify(j.engineVersion)}`);
  L.push(`catalogVersion: ${JSON.stringify(j.catalogVersion)}`);
  L.push(`mcpUsed: ${j.mcpUsed}`);
  L.push(`humanReviewed: ${j.humanReviewed}`);
  L.push("guardEvidence: none: this message cannot show that the guard hook was active; the Azure role of the identity is what keeps the tenant read-only");
  L.push("The verifier proves that a cited line exists in a sealed file and matches; it does not prove that the claim is a Well-Architected violation.");
  L.push("The data passed through the model provider. / Os dados passaram pelo provedor do modelo.");
  L.push("The report is not human reviewed. / O relatório não foi revisado por uma pessoa.");
  L.push("Use only report/report.md as the report; this message is a summary of numbers, not a report.");
  return `${L.join("\n")}\n`;
}
