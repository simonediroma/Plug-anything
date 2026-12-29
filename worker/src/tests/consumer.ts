import { getSkill, getVersionFiles } from "../catalog/store";
import { contributorCredential } from "../keys/store";
import { invalidateRegistryCache } from "../hub/registry/cache";
import { callLlm, callLlmTools, LlmError, type Credential, type Usage } from "../lib/llm";
import { generateScenarios, runBehaviour, type AskTools } from "./behaviour/loop";
import { SCENARIOS, scenariosFromEvals } from "./behaviour/scenario";
import { deferDelaySeconds, estimateBehaviourCost, estimateCost, monthlyCap, spentThisMonth } from "./budget";
import { parseModelRef, projectKey, referenceFallbacks, referenceModels, type ModelRef } from "./models";
import { generateIndependentPlan } from "./independent";
import { generatePlan, planFromEvals, TASKS, type Ask, type Meter, type Plan } from "./plan";
import { buildSkillContext, type FileReaders, type SkillContext } from "./context";
import { runTest } from "./run";
import { handleSuiteUnit, startSuiteRun, suiteFor } from "./suites/run";

// keyMode is the mode requested at enqueue; the consumer picks the key at run time (a contributor key may be added or
// deleted meanwhile) and records the mode actually used on test_runs. Keys are never in queue messages.
// kind (CR-5): "behaviour" = simulated-tools test of an embodied skill; absent in jobs queued before CR-5 = "text".
// model (CR-7): the reference-set entry (`provider:model`) this job measures; absent in jobs queued before M16 =
// the Anthropic TEST_MODEL they were queued for.
// unit (M17): a job of a benchmark-suite run (tests/suites/run.ts).
// fallback (CR-8): set when this job is the REFERENCE_FALLBACKS ref of a refused reference model (`from`), run as its own
// row (the refused run `fromRunId` keeps its own usage), with our reason; such a job never falls back again.
export type TestJob = {
  runId: string;
  skillId: string;
  versionDigest: string;
  keyMode: "project";
  kind?: "text" | "behaviour";
  model?: string;
  fallback?: { from: string; fromRunId: string; reason: string };
  // M17: one (item, run index) of a suite run; runId is the suite run's. without = this unit also measures the baseline.
  unit?: { item: number; run: number; without: boolean };
};
type JobMessage = Pick<Message<TestJob>, "body" | "attempts" | "ack" | "retry">;

export const MAX_ATTEMPTS = 4; // wrangler.toml max_retries = 3
// CR-8: a provider refusing or unable to serve the model; with a fallback configured, the run moves to it.
export const REFUSALS = new Set([401, 403, 404, 429]);
// CR-8 follow-up: request timeouts (408, our own fetch timeout as 504, Cloudflare's 524 when NVIDIA takes > 100 s) mean
// the provider is unavailable: with a fallback they are retried once, then the run moves to it. Other 5xx are unchanged.
export const UNAVAILABLE = new Set([408, 504, 524]);
const RETRY_ONCE_MS = 1000;
// Output tokens per provider call, the same on every provider and for every call of the runner (plan, independent tasks,
// verifier, answers, judge, skill use, scenarios, tool turns): a ceiling on each call's own maxTokens, so a reasoning
// model cannot run a single call past the gateway timeout. Sizing: docs/lessons.md (CR-8 follow-up).
export const MAX_OUTPUT_TOKENS = 2000;

const jobModel = (env: Env, job: TestJob) => job.model ?? `anthropic:${env.TEST_MODEL}`;

function insertRun(env: Env, job: TestJob) {
  return env.DB.prepare(
    `INSERT OR IGNORE INTO test_runs (id, skill_id, version_digest, model, key_mode, status, created_at, kind)
     VALUES (?, ?, ?, ?, ?, 'queued', ?, ?)`,
  )
    .bind(job.runId, job.skillId, job.versionDigest, jobModel(env, job), job.keyMode, new Date().toISOString(), job.kind ?? "text")
    .run();
}

// Same order as text jobs: a failed send leaves no row, so nothing claims a test that never ran.
export async function enqueueBehaviour(env: Env, skillId: string, versionDigest: string, model: string): Promise<void> {
  try {
    const job: TestJob = { runId: crypto.randomUUID(), skillId, versionDigest, keyMode: "project", kind: "behaviour", model };
    await env.TEST_JOBS.send(job);
    await insertRun(env, job);
  } catch {
    console.error("behaviour test: enqueue failed", { skillId }); // the text score stands; a re-test enqueues again
  }
}

// One text job per model of the reference set (CR-7), each its own run, checked against the cap when it starts.
// Enqueue before recording: a failed send leaves no row, so nothing claims a test that never ran.
// `only` (M17, /admin/retest) narrows the set to some of its refs.
export async function enqueueTest(env: Env, skillId: string, versionDigest: string, only?: string[]): Promise<string[]> {
  const runIds: string[] = [];
  for (const m of referenceModels(env).filter((r) => !only || only.includes(r.ref))) {
    const job: TestJob = { runId: crypto.randomUUID(), skillId, versionDigest, keyMode: "project", model: m.ref };
    await env.TEST_JOBS.send(job);
    await insertRun(env, job);
    runIds.push(job.runId);
  }
  return runIds;
}

// Only a version with no text run at all is enqueued: re-ingesting a version measured before a model joined the set
// does not start paid runs (those go through /admin/retest). A send that failed mid-set is also left to a re-test.
export async function enqueueTestIfNew(env: Env, skillId: string, versionDigest: string): Promise<void> {
  const known = await env.DB.prepare("SELECT 1 FROM test_runs WHERE version_digest = ? AND kind = 'text' LIMIT 1").bind(versionDigest).first();
  if (!known) await enqueueTest(env, skillId, versionDigest);
}

// Every file of the stored version, read from R2 by its manifest digest only.
export async function versionReaders(env: Env, digest: string): Promise<FileReaders> {
  const readers: FileReaders = new Map();
  for (const file of await getVersionFiles(env, digest)) {
    readers.set(file.path, async () => {
      const obj = await env.SKILL_FILES.get(`files/${file.sha256}`);
      if (!obj) throw new Error(`missing R2 object for ${file.path}`);
      return obj.text();
    });
  }
  return readers;
}

async function readFile(env: Env, digest: string, path: string): Promise<string | null> {
  const read = (await versionReaders(env, digest)).get(path);
  return read ? read() : null;
}

function setStatus(env: Env, runId: string, status: string) {
  return env.DB.prepare("UPDATE test_runs SET status = ? WHERE id = ?").bind(status, runId).run();
}

// CR-11: the AI Catalog carries scores, so its cached body goes when one lands. Best effort: the run stands without it.
export async function catalogChanged(env: Env): Promise<void> {
  await invalidateRegistryCache(env).catch(() => console.error("test run: catalog cache not invalidated"));
}

// Measured scores are informational for the index: a failed metadata refresh must not fail the run.
export async function refreshIndex(env: Env, skillId: string) {
  try {
    const [vector] = await env.VECTORIZE.getByIds([skillId]);
    if (vector) await env.VECTORIZE.upsert([{ ...vector, metadata: { ...vector.metadata, status: "verified" } }]);
  } catch {
    console.error("test run: vector status refresh failed", { skillId });
  }
}

// Our reasons for a run, the fallback's first (CR-8): never a provider body or a key.
const reasons = (job: TestJob, reason: string | null) => [job.fallback?.reason, reason].filter(Boolean).join("; ") || null;

// A run that cannot start, with the reason in our own words (never a provider body); no LLM call is made.
async function failRun(env: Env, msg: JobMessage, reason: string | null): Promise<void> {
  await env.DB.prepare("UPDATE test_runs SET status = 'failed', reason = ?, finished_at = ? WHERE id = ?")
    .bind(reasons(msg.body, reason), new Date().toISOString(), msg.body.runId)
    .run();
  msg.ack();
}

// CR-8: the run starts over, plan included, on the fallback ref as a new run with its own row, so neither a score nor a
// run's usage mixes two providers. Sent as a new message: it goes through the price, key and cap checks of its own model.
// Enqueue before recording, like every job; the caller then closes the refused run.
async function fallBack(env: Env, job: TestJob, from: ModelRef, to: ModelRef, why: string): Promise<void> {
  const next: TestJob = {
    ...job,
    runId: crypto.randomUUID(),
    model: to.ref,
    fallback: { from: from.ref, fromRunId: job.runId, reason: `fallback from ${from.ref}: ${why}` },
  };
  await env.TEST_JOBS.send(next);
  await insertRun(env, next);
}

export const ORIGINS = { evals: "author", generated: "generated-from-skill", independent: "generated-independent" } as const;

// CR-7: a skill without author-written evals gets independent tasks (description + category), checked by a verifier
// that reads the same context as the run (SKILL.md + linked references). If fewer than TASKS survive or the reply is
// unusable, the run falls back to tasks generated from the skill, labelled as such, with the reason on the plan.
// Provider errors are not swallowed: they keep their retry rules.
export async function planWithoutEvals(
  ask: Ask,
  skill: { id: string; description: string },
  skillMd: string,
  contextText: string,
): Promise<Plan & Record<string, unknown>> {
  try {
    return await generateIndependentPlan(ask, { id: skill.id, description: skill.description, skillText: contextText });
  } catch (e) {
    if (e instanceof LlmError) throw e;
    return { ...(await generatePlan(ask, skillMd)), independentFailed: (e as Error).message };
  }
}

// Every call is metered, failures included (lesson M7); agent calls also count their tokens with/without the skill.
// CR-8 follow-up: replies the provider stopped at the cap are counted, so a cut reply never reads as the model's.
// retry429: with a fallback, a 429 or a timeout is retried once (metered) before the run moves to the fallback (CR-8).
export function meteredCalls(cred: Credential, model: string, retry429: boolean) {
  const usage = { spent: 0, cut: 0, tokens: { in: 0, out: 0, with: 0, without: 0 } };
  const meter = (u: Usage, tag?: Meter) => {
    if (u.truncated) usage.cut++;
    usage.spent += u.costUsd;
    usage.tokens.in += u.inputTokens;
    usage.tokens.out += u.outputTokens;
    if (tag) usage.tokens[tag] += u.inputTokens + u.outputTokens;
  };
  const retryOnce = async <T>(call: () => Promise<T>): Promise<T> => {
    try {
      return await call();
    } catch (e) {
      if (!retry429 || !(e instanceof LlmError) || (e.status !== 429 && !UNAVAILABLE.has(e.status))) throw e;
      usage.spent += e.costUsd;
      await new Promise((r) => setTimeout(r, RETRY_ONCE_MS));
      return call();
    }
  };
  const ask: Ask = async ({ meter: tag, onTruncated, ...req }) => {
    try {
      const res = await retryOnce(() => callLlm(cred, { ...req, model, maxTokens: Math.min(req.maxTokens, MAX_OUTPUT_TOKENS) }));
      meter(res, tag);
      if (res.truncated) onTruncated?.();
      return res.text;
    } catch (e) {
      if (e instanceof LlmError) usage.spent += e.costUsd;
      throw e;
    }
  };
  const askTools: AskTools = async ({ meter: tag, ...req }) => {
    try {
      const res = await retryOnce(() => callLlmTools(cred, { ...req, model, maxTokens: Math.min(req.maxTokens, MAX_OUTPUT_TOKENS) }));
      meter(res, tag);
      return res;
    } catch (e) {
      if (e instanceof LlmError) usage.spent += e.costUsd;
      throw e;
    }
  };
  const cutNote = () => (usage.cut === 0 ? null : `${usage.cut} repl${usage.cut === 1 ? "y" : "ies"} cut at the ${MAX_OUTPUT_TOKENS}-token cap`);
  return { ask, askTools, usage, cutNote };
}

export async function handleTestJob(env: Env, msg: JobMessage): Promise<void> {
  const job = msg.body;
  if (job.unit) return handleSuiteUnit(env, msg);
  await insertRun(env, job);
  const run = await env.DB.prepare("SELECT status, key_mode, cost_usd FROM test_runs WHERE id = ?")
    .bind(job.runId)
    .first<{ status: string; key_mode: "project" | "byok"; cost_usd: number }>();
  if (run?.status === "done" || run?.status === "failed") return msg.ack(); // redelivery

  // CR-7: a model without a price (or no longer a known provider) is never run: its spend could not be metered.
  let ref: ModelRef;
  try {
    ref = parseModelRef(jobModel(env, job));
  } catch (e) {
    return failRun(env, msg, (e as Error).message);
  }

  const skill = await getSkill(env, job.skillId);
  const readers = skill?.current_version === job.versionDigest ? await versionReaders(env, job.versionDigest) : null;
  const skillMd = readers?.has("SKILL.md") ? await readers.get("SKILL.md")!() : null;
  const behaviour = job.kind === "behaviour";
  const context: SkillContext | null =
    skillMd !== null && (!behaviour || skill?.has_embodied === 1)
      ? await buildSkillContext(skillMd, readers!, behaviour ? ["references/embodied.md"] : [])
      : null;
  // Superseded version, or a behaviour job for a skill that is no longer embodied.
  if (context === null) {
    return failRun(env, msg, skill?.current_version === job.versionDigest ? "skipped: the skill is no longer embodied" : "skipped: this version is no longer current");
  }
  // BYOK (M8): the key of the contributor the skill was submitted on behalf of; their runs are outside our monthly cap.
  // Looked up by GitHub id (CR-3): a skill without one (ingested before CR-3) runs on the project key, within the cap.
  // A retry that already spent on the project key stays on it: switching modes would move that spend out of the cap.
  // CR-7: a contributor's run is recorded under the model it actually used, once: the job of the first reference model
  // takes it, the other models' jobs are not run (we pay for the reference set only without a contributor key).
  const pinnedProject = run?.key_mode === "project" && (run.cost_usd ?? 0) > 0;
  const byok = skill?.on_behalf_of_id && !pinnedProject ? await contributorCredential(env, skill.on_behalf_of_id) : null;
  const first = !job.model || (job.fallback?.from ?? job.model) === referenceModels(env)[0]?.ref;
  if (byok && !first) return failRun(env, msg, "skipped: the contributor's key runs on its own model only");
  // CR-8: project-key runs of a reference model with a configured fallback move to it on refusal or a missing key.
  const fallback = byok || job.fallback ? undefined : referenceFallbacks(env).get(ref.ref);
  const apiKey = byok ? byok.apiKey : projectKey(env, ref.provider);
  if (apiKey === null && fallback) await fallBack(env, job, ref, fallback, `no project key for ${ref.provider}`);
  if (apiKey === null) return failRun(env, msg, `skipped: no project key for ${ref.provider}`);
  const cred: Credential = byok ?? { provider: ref.provider, apiKey };
  const model = byok?.model ?? ref.model;
  const modelRef = `${cred.provider}:${model}`;
  // M17: a skill that names an approved suite with items of this kind is measured on them, N runs each (no fallback:
  // a suite run never mixes providers, and the public set has none since CR-10).
  const suite = suiteFor(skillMd!, behaviour ? "behaviour" : "text");
  if (suite) return startSuiteRun(env, msg, { ref, model, modelRef, byok: byok !== null, context, suite });
  const now = new Date();
  // Project-key estimates only, on the job's own provider prices: BYOK runs are outside our cap.
  const estimate = byok
    ? 0
    : behaviour
      ? estimateBehaviourCost(model, context.text.length, SCENARIOS, undefined, ref.provider)
      : estimateCost(model, context.text.length, TASKS, ref.provider);
  if (estimate > monthlyCap(env)) return failRun(env, msg, "a run on this model could never fit under the monthly cap");
  // Checked per model run: over the cap this model waits, models already measured keep their scores.
  if (!byok && (await spentThisMonth(env, now)) + estimate > monthlyCap(env)) {
    await setStatus(env, job.runId, "deferred_cap");
    await env.TEST_JOBS.send(job, { delaySeconds: deferDelaySeconds(now) });
    return msg.ack();
  }

  const contextFiles = JSON.stringify({ included: context.included, omitted: context.omitted });
  await env.DB.prepare("UPDATE test_runs SET status = 'running', key_mode = ?, model = ?, context_files = ? WHERE id = ?")
    .bind(byok ? "byok" : "project", modelRef, contextFiles, job.runId)
    .run();
  // CR-8: with a fallback, a 429 or a timeout is retried once here (metered) before the run moves to the fallback.
  const calls = meteredCalls(cred, model, fallback !== undefined);
  const { ask, askTools, usage } = calls;
  const tokens = usage.tokens;
  const cutNote = calls.cutNote;

  try {
    let result: { scoreWith: number; scoreWithout: number; skillUse: number | null; skillUseNote: string | null };
    let origin: string;
    let taskCount: number;
    let plan: string;
    if (behaviour) {
      const evalsJson = await readFile(env, job.versionDigest, "evals/evals.json");
      const fromEvals = evalsJson !== null ? scenariosFromEvals(evalsJson) : [];
      const source = fromEvals.length > 0 ? "evals" : "generated";
      const embodiedMd = await readFile(env, job.versionDigest, "references/embodied.md");
      const scenarios = fromEvals.length > 0 ? fromEvals : await generateScenarios(ask, embodiedMd ?? context.text);
      const res = await runBehaviour(askTools, ask, context.text, scenarios);
      result = res;
      origin = ORIGINS[source];
      taskCount = Math.min(scenarios.length, SCENARIOS);
      plan = JSON.stringify({ source, scenarios: res.scenarios });
    } else {
      const evals = await readFile(env, job.versionDigest, "evals/evals.json");
      const p = evals !== null ? planFromEvals(evals) : await planWithoutEvals(ask, skill!, skillMd!, context.text);
      await env.DB.prepare("UPDATE test_runs SET plan = ? WHERE id = ?").bind(JSON.stringify(p), job.runId).run();
      result = await runTest(ask, context.text, p);
      origin = ORIGINS[p.source];
      taskCount = p.tasks.length;
      plan = JSON.stringify(p);
    }
    const done = new Date().toISOString();
    const kind = behaviour ? "behaviour" : "text";
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE test_runs SET status = 'done', score_with = ?, score_without = ?, plan = ?, task_origin = ?, skill_use = ?, reason = ?,
           cost_usd = cost_usd + ?, tokens_in = tokens_in + ?, tokens_out = tokens_out + ?, finished_at = ? WHERE id = ?`,
      ).bind(result.scoreWith, result.scoreWithout, plan, origin, result.skillUse, reasons(job, [result.skillUseNote, cutNote()].filter(Boolean).join("; ") || null), usage.spent, tokens.in, tokens.out, done,
        job.runId),
      // One score per (version, model, kind), only while this version is current: a newer version starts unverified.
      env.DB.prepare(
        `INSERT OR REPLACE INTO skill_scores (skill_id, version_digest, model, kind, score_with, score_without, task_count, task_origin,
           skill_use, tokens_with, tokens_without, run_id, measured_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13 FROM skills WHERE id = ?1 AND current_version = ?2`,
      ).bind(job.skillId, job.versionDigest, modelRef, kind, result.scoreWith, result.scoreWithout, taskCount, origin, result.skillUse,
        tokens.with, tokens.without, job.runId, done),
      // "Verified" keeps its meaning (CR-7): a measured text score on any model. Behaviour never changes status (CR-5).
      // updated_at refreshes cached pages.
      env.DB.prepare(
        `UPDATE skills SET status = CASE WHEN ?1 = 'text' THEN 'verified' ELSE status END, updated_at = ?2 WHERE id = ?3 AND current_version = ?4`,
      ).bind(kind, done, job.skillId, job.versionDigest),
    ]);
    await catalogChanged(env);
    if (!behaviour) {
      await refreshIndex(env, job.skillId);
      // The reference model, not its fallback: the behaviour run tries the reference provider first too.
      if (skill?.has_embodied === 1) await enqueueBehaviour(env, job.skillId, job.versionDigest, job.fallback?.from ?? jobModel(env, job));
    }
    msg.ack();
  } catch (e) {
    // CR-8: a refusal (429 already retried once) is final for this provider: with a fallback the run starts over there;
    // without one it fails with the reason. A timeout (retried once) is unavailability: with a fallback it moves there
    // too; without one it keeps the queue's retries, like every other 5xx and network error.
    const unavailable = !byok && fallback !== undefined && e instanceof LlmError && UNAVAILABLE.has(e.status);
    const refused = !byok && e instanceof LlmError && REFUSALS.has(e.status) && (e.status !== 429 || fallback !== undefined);
    const retry = !refused && !unavailable && e instanceof LlmError && e.retryable && msg.attempts < MAX_ATTEMPTS;
    // Mapped codes and our own messages only: never provider bodies or keys.
    console.error("test run failed", { runId: job.runId, error: e instanceof LlmError ? e.message : String((e as Error)?.message) });
    // Every final failure says why in our words (e.g. 402 when trial credits end, an unusable plan); never a provider's
    // body: LlmError carries only a code and a status, and the runner's own errors are fixed texts.
    const reason = retry
      ? null
      : !(e instanceof LlmError)
        ? `run error: ${String((e as Error)?.message ?? e).slice(0, 200)}`
        : unavailable
          ? `${cred.provider} unavailable (${e.status})`
          : refused
            ? `${cred.provider} refused (${e.status})`
            : `${cred.provider} error: ${e.code} (${e.status})`;
    if ((refused || unavailable) && fallback) await fallBack(env, job, ref, fallback, reason!);
    // The refused run keeps its own usage and is finished; its fallback is a separate run.
    await env.DB.prepare(
      `UPDATE test_runs SET status = ?, reason = COALESCE(?, reason), cost_usd = cost_usd + ?, tokens_in = tokens_in + ?, tokens_out = tokens_out + ?,
         finished_at = ? WHERE id = ?`,
    )
      .bind(retry ? "queued" : "failed", reason === null ? null : reasons(job, [reason, cutNote()].filter(Boolean).join("; ")), usage.spent, tokens.in, tokens.out, new Date().toISOString(), job.runId)
      .run();
    if (retry) msg.retry({ delaySeconds: 60 });
    else msg.ack();
  }
}
