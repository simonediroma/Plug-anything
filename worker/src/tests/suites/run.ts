// M17 (CR-6): a skill that names an approved benchmark suite is measured on its fixed items, each run N times with the
// skill and N times without it (the without side reused from the suite's baseline when there is one). One queue job per
// (item, run index) keeps every job as short as one of today's runs; the last unit to finish computes the score.
import { getSkill } from "../../catalog/store";
import { contributorCredential } from "../../keys/store";
import { LlmError, type Credential } from "../../lib/llm";
import { AGENT_SYSTEM, runScenario, score, type AskTools } from "../behaviour/loop";
import { estimateSuiteUnitCost, deferDelaySeconds, monthlyCap, spentThisMonth } from "../budget";
import {
  catalogChanged,
  enqueueBehaviour,
  MAX_ATTEMPTS,
  meteredCalls,
  refreshIndex,
  versionReaders,
  type TestJob,
} from "../consumer";
import { buildSkillContext, type SkillContext } from "../context";
import { judge } from "../judge";
import { parseModelRef, projectKey, type ModelRef } from "../models";
import { wrap, type Ask } from "../plan";
import { SKILL_SYSTEM } from "../run";
import { meanSkillUse, skillUse } from "../skill-use";
import { parseFrontmatter } from "../../catalog/frontmatter";
import { findBaseline, recordBaseline, type BaselineKey } from "./baseline";
import { bundledDigest, findSuite, type BundledSuite } from "./bundled";
import { benchmarkRef, type BehaviourItem, type TextItem } from "./parse";
import { itemMeans, meanInterval, passAll } from "./stats";

type Kind = "text" | "behaviour";
type JobMessage = Pick<Message<TestJob>, "body" | "attempts" | "ack" | "retry">;
export type SuitePlan = { source: "suite"; suite: string; version: string; digest: string; kind: Kind; runs: number; items: string[]; baseline: string | null };

const DEFAULT_RUNS = 5;
const DEFAULT_ITEMS = 10;
const MAX_CONFIG = 20;

// SUITE_RUNS (N) and SUITE_ITEMS (items of each kind, in file order) are configuration, so the owner can shrink them
// (spec §10). An invalid value falls back to the default with a log line.
function intVar(v: unknown, fallback: number, name: string): number {
  if (v === undefined || v === "") return fallback;
  const n = Number(v);
  if (Number.isInteger(n) && n >= 1 && n <= MAX_CONFIG) return n;
  console.error(`${name} is not an integer in 1..${MAX_CONFIG}: using ${fallback}`);
  return fallback;
}
export const suiteRuns = (env: Env) => intVar(env.SUITE_RUNS, DEFAULT_RUNS, "SUITE_RUNS");
export const suiteItems = (env: Env) => intVar(env.SUITE_ITEMS, DEFAULT_ITEMS, "SUITE_ITEMS");

export const suiteOrigin = (p: { suite: string; version: string }) => `suite:${p.suite}@${p.version}`;
const itemsOf = (s: BundledSuite, kind: Kind): (TextItem | BehaviourItem)[] => (kind === "text" ? s.text : s.behaviour);

// The approved suite this skill names, if it has items of this kind; else the run keeps today's method. An unknown or
// unapproved suite cannot pass the pipeline; here it only falls back, with a log line.
export function suiteFor(skillMd: string, kind: Kind): BundledSuite | null {
  let ref;
  try {
    ref = benchmarkRef(parseFrontmatter(skillMd));
  } catch {
    return null;
  }
  if (ref === null) return null;
  const suite = findSuite(ref);
  if (suite === null) console.error("benchmark suite not available: today's method", { suite: ref.name });
  return suite && itemsOf(suite, kind).length > 0 ? suite : null;
}

// The digest a suite version was first run with is pinned; a bundled file that differs is never run under it.
async function pinnedDigestOk(env: Env, s: BundledSuite): Promise<{ ok: boolean; digest: string }> {
  const digest = await bundledDigest(s);
  await env.DB.prepare("INSERT OR IGNORE INTO benchmark_suites (name, version, digest, pinned_at) VALUES (?, ?, ?, ?)")
    .bind(s.name, s.version, digest, new Date().toISOString())
    .run();
  const pinned = await env.DB.prepare("SELECT digest FROM benchmark_suites WHERE name = ? AND version = ?").bind(s.name, s.version).first<string>("digest");
  return { ok: pinned === digest, digest };
}

async function failSuiteRun(env: Env, runId: string, reason: string): Promise<void> {
  await env.DB.prepare("UPDATE test_runs SET status = 'failed', reason = ?, finished_at = ? WHERE id = ? AND status != 'done'")
    .bind(reason.slice(0, 300), new Date().toISOString(), runId)
    .run();
}

export type SuiteStart = { ref: ModelRef; model: string; modelRef: string; byok: boolean; context: SkillContext; suite: BundledSuite };

// Plans the suite run (no LLM call), checks the whole run against the cap, then enqueues one job per (item, run).
export async function startSuiteRun(env: Env, msg: JobMessage, s: SuiteStart): Promise<void> {
  const job = msg.body;
  const kind: Kind = job.kind === "behaviour" ? "behaviour" : "text";
  const fail = async (reason: string) => {
    await failSuiteRun(env, job.runId, reason);
    msg.ack();
  };
  const pin = await pinnedDigestOk(env, s.suite);
  if (!pin.ok) return fail(`suite ${s.suite.name}@${s.suite.version} changed under its version: not run (a change must be a new version)`);
  const runs = suiteRuns(env);
  const items = itemsOf(s.suite, kind).slice(0, suiteItems(env));
  const key: BaselineKey = { suite: s.suite.name, version: s.suite.version, model: s.modelRef, kind };
  const baseline = await findBaseline(env, key, runs, items.length);
  // Checked for the whole run when it starts, then again per unit (a unit over the cap waits like any run).
  const estimate = s.byok ? 0 : items.length * runs * estimateSuiteUnitCost(kind, s.model, s.context.text.length, baseline === null, s.ref.provider);
  if (estimate > monthlyCap(env)) return fail("a suite run on this model could never fit under the monthly cap");
  const now = new Date();
  if (!s.byok && (await spentThisMonth(env, now)) + estimate > monthlyCap(env)) {
    await env.DB.prepare("UPDATE test_runs SET status = 'deferred_cap' WHERE id = ?").bind(job.runId).run();
    await env.TEST_JOBS.send(job, { delaySeconds: deferDelaySeconds(now) });
    return msg.ack();
  }
  const plan: SuitePlan = { source: "suite", suite: s.suite.name, version: s.suite.version, digest: pin.digest, kind, runs, items: items.map((i) => i.id), baseline };
  await env.DB.prepare("UPDATE test_runs SET status = 'running', key_mode = ?, model = ?, context_files = ?, plan = ?, task_origin = ? WHERE id = ?")
    .bind(s.byok ? "byok" : "project", s.modelRef, JSON.stringify({ included: s.context.included, omitted: s.context.omitted }), JSON.stringify(plan), suiteOrigin(plan), job.runId)
    .run();
  for (let item = 0; item < items.length; item++) {
    for (let run = 0; run < runs; run++) await env.TEST_JOBS.send({ ...job, unit: { item, run, without: baseline === null } });
  }
  msg.ack();
}

type UnitResult = { withPassed: number; withTotal: number; withoutPassed: number | null; withoutTotal: number | null; skillUse: number | null; costWithout: number };

// One item, once with the skill and (unless the baseline is reused) once without; spend of the without side kept apart.
async function runItem(ask: Ask, askTools: AskTools, usage: { spent: number }, skillText: string, item: TextItem | BehaviourItem, without: boolean): Promise<UnitResult> {
  if ("assertions" in item) {
    const outWith = await ask({ system: `${SKILL_SYSTEM}\n\n${wrap("skill", skillText)}`, prompt: item.prompt, maxTokens: 4000, meter: "with" });
    const withPassed = await judge(ask, item, outWith);
    const use = await skillUse(ask, skillText, item.prompt, outWith);
    const mark = usage.spent;
    let withoutPassed: number | null = null;
    if (without) withoutPassed = await judge(ask, item, await ask({ prompt: item.prompt, maxTokens: 4000, meter: "without" }));
    const n = item.assertions.length;
    return { withPassed, withTotal: n, withoutPassed, withoutTotal: without ? n : null, skillUse: use.value, costWithout: usage.spent - mark };
  }
  const sc = item.scenario;
  const withRun = await runScenario(askTools, `${AGENT_SYSTEM}\n\n${SKILL_SYSTEM}\n\n${wrap("skill", skillText)}`, sc, "with");
  const withRes = await score(ask, sc, withRun);
  const use = await skillUse(ask, skillText, sc.prompt, withRun.transcript);
  const mark = usage.spent;
  const withoutRes = without ? await score(ask, sc, await runScenario(askTools, AGENT_SYSTEM, sc, "without")) : null;
  const passed = (r: { passed: boolean | null }[]) => r.filter((x) => x.passed === true).length;
  return {
    withPassed: passed(withRes),
    withTotal: withRes.length,
    withoutPassed: withoutRes && passed(withoutRes),
    withoutTotal: withoutRes && withoutRes.length,
    skillUse: use.value,
    costWithout: usage.spent - mark,
  };
}

// Records an attempt; spend and tokens add up across attempts (a retried attempt's spend counts against the cap).
function upsertUnit(env: Env, runId: string, u: { item: number; run: number }, status: string, keyMode: string, r: UnitResult | null, usage: { spent: number; tokens: { in: number; out: number; with: number; without: number } }, reason: string | null) {
  return env.DB.prepare(
    `INSERT INTO suite_units (run_id, item, run, status, key_mode, with_passed, with_total, without_passed, without_total, skill_use, tokens_with,
       tokens_without, tokens_in, tokens_out, cost_usd, cost_without, reason, finished_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)
     ON CONFLICT (run_id, item, run) DO UPDATE SET status = excluded.status, with_passed = excluded.with_passed, with_total = excluded.with_total,
       without_passed = excluded.without_passed, without_total = excluded.without_total, skill_use = excluded.skill_use,
       tokens_with = excluded.tokens_with, tokens_without = excluded.tokens_without, tokens_in = tokens_in + excluded.tokens_in,
       tokens_out = tokens_out + excluded.tokens_out, cost_usd = cost_usd + excluded.cost_usd, cost_without = cost_without + excluded.cost_without,
       reason = excluded.reason, finished_at = excluded.finished_at`,
  )
    .bind(runId, u.item, u.run, status, keyMode, r?.withPassed ?? null, r?.withTotal ?? null, r?.withoutPassed ?? null, r?.withoutTotal ?? null, r?.skillUse ?? null,
      usage.tokens.with, usage.tokens.without, usage.tokens.in, usage.tokens.out, usage.spent, r?.costWithout ?? 0, reason, new Date().toISOString())
    .run();
}

type RunRow = { status: string; key_mode: "project" | "byok"; model: string; plan: string };

export async function handleSuiteUnit(env: Env, msg: JobMessage): Promise<void> {
  const job = msg.body;
  const u = job.unit!;
  const run = await env.DB.prepare("SELECT status, key_mode, model, plan FROM test_runs WHERE id = ?").bind(job.runId).first<RunRow>();
  if (run?.status !== "running") return msg.ack(); // the run failed, finished or was never planned
  const prior = await env.DB.prepare("SELECT status FROM suite_units WHERE run_id = ? AND item = ? AND run = ?").bind(job.runId, u.item, u.run).first<string>("status");
  if (prior === "done" || prior === "failed") return msg.ack(); // redelivery
  const fail = async (reason: string) => {
    await failSuiteRun(env, job.runId, reason);
    msg.ack();
  };
  const plan = JSON.parse(run.plan) as SuitePlan;
  const skill = await getSkill(env, job.skillId);
  if (skill?.current_version !== job.versionDigest) return fail("skipped: this version is no longer current");
  const suite = findSuite({ name: plan.suite, version: plan.version });
  if (!suite || (await bundledDigest(suite)) !== plan.digest) return fail(`suite ${plan.suite}@${plan.version} is no longer the one planned: not run`);
  const item = itemsOf(suite, plan.kind).find((i) => i.id === plan.items[u.item]);
  if (!item) return fail(`suite item ${u.item} not found`);

  let ref: ModelRef;
  try {
    ref = parseModelRef(run.model);
  } catch (e) {
    return fail((e as Error).message);
  }
  // The key mode chosen when the run started holds for every unit: a contributor's key that is gone or now names another
  // model ends the run (its units must all measure the same model).
  let cred: Credential;
  if (run.key_mode === "byok") {
    const byok = skill.on_behalf_of_id ? await contributorCredential(env, skill.on_behalf_of_id) : null;
    if (!byok || `${byok.provider}:${byok.model}` !== run.model) return fail("the contributor's key changed during the suite run");
    cred = byok;
  } else {
    const apiKey = projectKey(env, ref.provider);
    if (apiKey === null) return fail(`skipped: no project key for ${ref.provider}`);
    cred = { provider: ref.provider, apiKey };
  }
  const readers = await versionReaders(env, job.versionDigest);
  const skillMd = await readers.get("SKILL.md")!();
  const context = await buildSkillContext(skillMd, readers, plan.kind === "behaviour" ? ["references/embodied.md"] : []);
  if (run.key_mode === "project") {
    const now = new Date();
    const estimate = estimateSuiteUnitCost(plan.kind, ref.model, context.text.length, u.without, ref.provider);
    if ((await spentThisMonth(env, now)) + estimate > monthlyCap(env)) {
      await env.TEST_JOBS.send(job, { delaySeconds: deferDelaySeconds(now) });
      return msg.ack();
    }
  }

  const { ask, askTools, usage, cutNote } = meteredCalls(cred, ref.model, false);
  try {
    const r = await runItem(ask, askTools, usage, context.text, item, u.without);
    await upsertUnit(env, job.runId, u, "done", run.key_mode, r, usage, cutNote());
  } catch (e) {
    // Provider errors keep their retry rules; a runner error (e.g. a judge reply still invalid after its retry) is retried
    // by the queue too, so one bad reply among a suite's many calls does not end the whole run. Never a provider body.
    const retry = (!(e instanceof LlmError) || e.retryable) && msg.attempts < MAX_ATTEMPTS;
    const reason = e instanceof LlmError ? `${cred.provider} error: ${e.code} (${e.status})` : `run error: ${String((e as Error)?.message ?? e).slice(0, 200)}`;
    console.error("suite unit failed", { runId: job.runId, item: u.item, run: u.run, error: reason });
    await upsertUnit(env, job.runId, u, retry ? "retrying" : "failed", run.key_mode, null, usage, reason);
    if (retry) return msg.retry({ delaySeconds: 60 });
    return fail(`item ${plan.items[u.item]} run ${u.run + 1}: ${reason}`);
  }
  const done = await env.DB.prepare("SELECT count(*) AS n FROM suite_units WHERE run_id = ? AND status = 'done'").bind(job.runId).first<number>("n");
  if (done === plan.items.length * plan.runs) await finishSuiteRun(env, job, plan, skill.has_embodied === 1);
  msg.ack();
}

type UnitRow = { item: number; run: number; with_passed: number; with_total: number; without_passed: number | null; without_total: number | null; skill_use: number | null; tokens_with: number; tokens_without: number; tokens_in: number; tokens_out: number; cost_usd: number; cost_without: number; reason: string | null };

const units = async (env: Env, runId: string) =>
  (await env.DB.prepare("SELECT * FROM suite_units WHERE run_id = ? AND status = 'done' ORDER BY item, run").bind(runId).all<UnitRow>()).results;

// Per item, the pass fraction of each run, from one side of the units.
function byItem(rows: UnitRow[], side: "with" | "without", items: number): { frac: number[][]; all: boolean[][] } {
  const frac: number[][] = Array.from({ length: items }, () => []);
  const all: boolean[][] = Array.from({ length: items }, () => []);
  for (const r of rows) {
    const passed = side === "with" ? r.with_passed : r.without_passed!;
    const total = side === "with" ? r.with_total : r.without_total!;
    frac[r.item]!.push(total === 0 ? 0 : passed / total);
    all[r.item]!.push(passed === total);
  }
  return { frac, all };
}

async function finishSuiteRun(env: Env, job: TestJob, plan: SuitePlan, embodied: boolean): Promise<void> {
  const mine = await units(env, job.runId);
  const base = plan.baseline === null ? mine : await units(env, plan.baseline);
  const n = plan.items.length;
  if (base.length !== n * plan.runs || base.some((r) => r.without_passed === null || r.without_total === null)) {
    return failSuiteRun(env, job.runId, "the suite baseline is incomplete");
  }
  const w = byItem(mine, "with", n);
  const wo = byItem(base, "without", n);
  const sw = meanInterval(itemMeans(w.frac));
  const swo = meanInterval(itemMeans(wo.frac));
  const behaviour = plan.kind === "behaviour";
  const passWith = behaviour ? passAll(w.all) : null;
  const passWithout = behaviour ? passAll(wo.all) : null;
  const sum = (rows: UnitRow[], k: "tokens_with" | "tokens_without" | "tokens_in" | "tokens_out" | "cost_without") => rows.reduce((a, r) => a + r[k], 0);
  const cut = mine.filter((r) => r.reason !== null).length;
  const reason = cut === 0 ? null : `replies cut at the token cap in ${cut} of ${mine.length} units`;
  const origin = suiteOrigin(plan);
  const use = meanSkillUse(mine.map((r) => r.skill_use));
  const done = new Date().toISOString();
  const run = await env.DB.prepare("SELECT model FROM test_runs WHERE id = ?").bind(job.runId).first<string>("model");
  const statements = [
    // Spend stays on suite_units (counted there against the cap); the run row carries the tokens for the record.
    env.DB.prepare(
      `UPDATE test_runs SET status = 'done', score_with = ?, score_without = ?, task_origin = ?, skill_use = ?, reason = ?, tokens_in = ?, tokens_out = ?,
         finished_at = ? WHERE id = ? AND status = 'running'`,
    ).bind(Math.round(sw.mean), Math.round(swo.mean), origin, use, reason, sum(mine, "tokens_in"), sum(mine, "tokens_out"), done, job.runId),
    env.DB.prepare(
      `INSERT OR REPLACE INTO skill_scores (skill_id, version_digest, model, kind, score_with, score_without, task_count, task_origin, skill_use, tokens_with,
         tokens_without, run_id, measured_at, runs, with_low, with_high, without_low, without_high, pass_all_with, pass_all_without)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20 FROM skills WHERE id = ?1 AND current_version = ?2`,
    ).bind(job.skillId, job.versionDigest, run, plan.kind, Math.round(sw.mean), Math.round(swo.mean), n, origin, use,
      // Tokens per run of the whole suite, so they compare with the other scores' per-run tokens.
      Math.round(sum(mine, "tokens_with") / plan.runs), Math.round(sum(base, "tokens_without") / plan.runs), job.runId, done, plan.runs,
      sw.low, sw.high, swo.low, swo.high, passWith, passWithout),
    env.DB.prepare(`UPDATE skills SET status = CASE WHEN ?1 = 'text' THEN 'verified' ELSE status END, updated_at = ?2 WHERE id = ?3 AND current_version = ?4`)
      .bind(plan.kind, done, job.skillId, job.versionDigest),
  ];
  if (plan.baseline === null) {
    const key: BaselineKey = { suite: plan.suite, version: plan.version, model: run!, kind: plan.kind };
    statements.push(recordBaseline(env, key, plan.runs, n, job.runId, sum(mine, "cost_without"), done));
  }
  await env.DB.batch(statements);
  await catalogChanged(env);
  if (!behaviour) {
    await refreshIndex(env, job.skillId);
    if (embodied) await enqueueBehaviour(env, job.skillId, job.versionDigest, job.model ?? run!);
  }
}
