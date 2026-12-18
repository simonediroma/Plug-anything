import { getSkill, getVersionFiles } from "../catalog/store";
import { contributorCredential } from "../keys/store";
import { callLlm, callLlmTools, LlmError, type Credential } from "../lib/llm";
import { generateScenarios, runBehaviour, type AskTools } from "./behaviour/loop";
import { SCENARIOS, scenariosFromEvals } from "./behaviour/scenario";
import { deferDelaySeconds, estimateBehaviourCost, estimateCost, monthlyCap, spentThisMonth } from "./budget";
import { generatePlan, planFromEvals, TASKS, type Ask } from "./plan";
import { buildSkillContext, type FileReaders, type SkillContext } from "./context";
import { runTest } from "./run";

// keyMode is the mode requested at enqueue; the consumer picks the key at run time (a contributor key may be added or
// deleted meanwhile) and records the mode actually used on test_runs. Keys are never in queue messages.
// kind (CR-5): "behaviour" = simulated-tools test of an embodied skill; absent in jobs queued before CR-5 = "text".
export type TestJob = { runId: string; skillId: string; versionDigest: string; keyMode: "project"; kind?: "text" | "behaviour" };
type JobMessage = Pick<Message<TestJob>, "body" | "attempts" | "ack" | "retry">;

const MAX_ATTEMPTS = 4; // wrangler.toml max_retries = 3

function insertRun(env: Env, job: TestJob) {
  return env.DB.prepare(
    `INSERT OR IGNORE INTO test_runs (id, skill_id, version_digest, model, key_mode, status, created_at, kind)
     VALUES (?, ?, ?, ?, ?, 'queued', ?, ?)`,
  )
    .bind(job.runId, job.skillId, job.versionDigest, env.TEST_MODEL, job.keyMode, new Date().toISOString(), job.kind ?? "text")
    .run();
}

// Same order as text jobs: a failed send leaves no row, so nothing claims a test that never ran.
async function enqueueBehaviour(env: Env, skillId: string, versionDigest: string): Promise<void> {
  try {
    const job: TestJob = { runId: crypto.randomUUID(), skillId, versionDigest, keyMode: "project", kind: "behaviour" };
    await env.TEST_JOBS.send(job);
    await insertRun(env, job);
  } catch {
    console.error("behaviour test: enqueue failed", { skillId }); // the text score stands; a re-test enqueues again
  }
}

// Enqueue before recording: if the send fails no row exists, so the next ingest of this version enqueues again.
export async function enqueueTest(env: Env, skillId: string, versionDigest: string): Promise<string> {
  const job: TestJob = { runId: crypto.randomUUID(), skillId, versionDigest, keyMode: "project" };
  await env.TEST_JOBS.send(job);
  await insertRun(env, job);
  return job.runId;
}

export async function enqueueTestIfNew(env: Env, skillId: string, versionDigest: string): Promise<void> {
  const known = await env.DB.prepare("SELECT 1 FROM test_runs WHERE version_digest = ? AND kind = 'text' LIMIT 1").bind(versionDigest).first();
  if (!known) await enqueueTest(env, skillId, versionDigest);
}

// Every file of the stored version, read from R2 by its manifest digest only.
async function versionReaders(env: Env, digest: string): Promise<FileReaders> {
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

// Measured scores are informational for the index: a failed metadata refresh must not fail the run.
async function refreshIndex(env: Env, skillId: string) {
  try {
    const [vector] = await env.VECTORIZE.getByIds([skillId]);
    if (vector) await env.VECTORIZE.upsert([{ ...vector, metadata: { ...vector.metadata, status: "verified" } }]);
  } catch {
    console.error("test run: vector status refresh failed", { skillId });
  }
}

export async function handleTestJob(env: Env, msg: JobMessage): Promise<void> {
  const job = msg.body;
  await insertRun(env, job);
  const run = await env.DB.prepare("SELECT status, key_mode, cost_usd FROM test_runs WHERE id = ?")
    .bind(job.runId)
    .first<{ status: string; key_mode: "project" | "byok"; cost_usd: number }>();
  if (run?.status === "done" || run?.status === "failed") return msg.ack(); // redelivery

  const skill = await getSkill(env, job.skillId);
  const readers = skill?.current_version === job.versionDigest ? await versionReaders(env, job.versionDigest) : null;
  const skillMd = readers?.has("SKILL.md") ? await readers.get("SKILL.md")!() : null;
  const behaviour = job.kind === "behaviour";
  const context: SkillContext | null =
    skillMd !== null && (!behaviour || skill?.has_embodied === 1)
      ? await buildSkillContext(skillMd, readers!, behaviour ? ["references/embodied.md"] : [])
      : null;
  // BYOK (M8): the key of the contributor the skill was submitted on behalf of; their runs are outside our monthly cap.
  // Looked up by GitHub id (CR-3): a skill without one (ingested before CR-3) runs on the project key, within the cap.
  // A retry that already spent on the project key stays on it: switching modes would move that spend out of the cap.
  const pinnedProject = run?.key_mode === "project" && (run.cost_usd ?? 0) > 0;
  const byok =
    skill?.on_behalf_of_id && skillMd !== null && !pinnedProject ? await contributorCredential(env, skill.on_behalf_of_id) : null;
  const cred: Credential = byok ?? { provider: "anthropic", apiKey: env.ANTHROPIC_API_KEY };
  const model = byok?.model ?? env.TEST_MODEL;
  const now = new Date();
  // Project-key estimates only (Anthropic prices): BYOK runs are outside our cap.
  const estimate =
    context && !byok ? (behaviour ? estimateBehaviourCost(model, context.text.length) : estimateCost(model, context.text.length, TASKS)) : 0;
  // Superseded version (or a behaviour job for a skill that is no longer embodied), or a test that could never fit under the cap.
  if (context === null || (!byok && estimate > monthlyCap(env))) {
    await env.DB.prepare("UPDATE test_runs SET status = 'failed', finished_at = ? WHERE id = ?").bind(now.toISOString(), job.runId).run();
    return msg.ack();
  }
  if (!byok && (await spentThisMonth(env, now)) + estimate > monthlyCap(env)) {
    await setStatus(env, job.runId, "deferred_cap");
    await env.TEST_JOBS.send(job, { delaySeconds: deferDelaySeconds(now) });
    return msg.ack();
  }

  const contextFiles = JSON.stringify({ included: context.included, omitted: context.omitted });
  await env.DB.prepare("UPDATE test_runs SET status = 'running', key_mode = ?, model = ?, context_files = ? WHERE id = ?")
    .bind(byok ? "byok" : "project", model, contextFiles, job.runId)
    .run();
  let spent = 0;
  const ask: Ask = async (req) => {
    try {
      const res = await callLlm(cred, { ...req, model });
      spent += res.costUsd;
      return res.text;
    } catch (e) {
      if (e instanceof LlmError) spent += e.costUsd;
      throw e;
    }
  };

  const askTools: AskTools = async (req) => {
    try {
      const res = await callLlmTools(cred, { ...req, model });
      spent += res.costUsd;
      return res;
    } catch (e) {
      if (e instanceof LlmError) spent += e.costUsd;
      throw e;
    }
  };

  try {
    if (behaviour) {
      const evalsJson = await readFile(env, job.versionDigest, "evals/evals.json");
      const fromEvals = evalsJson !== null ? scenariosFromEvals(evalsJson) : [];
      const source = fromEvals.length > 0 ? "evals" : "generated";
      const embodiedMd = await readFile(env, job.versionDigest, "references/embodied.md");
      const scenarios = fromEvals.length > 0 ? fromEvals : await generateScenarios(ask, embodiedMd ?? context.text);
      const result = await runBehaviour(askTools, ask, context.text, scenarios);
      const done = new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE test_runs SET status = 'done', score_with = ?, score_without = ?, plan = ?, cost_usd = cost_usd + ?, finished_at = ? WHERE id = ?",
        ).bind(result.scoreWith, result.scoreWithout, JSON.stringify({ source, scenarios: result.scenarios }), spent, done, job.runId),
        // Shown apart from the text score and never changes skills.status (CR-5). updated_at refreshes cached pages.
        env.DB.prepare(
          `UPDATE skills SET behaviour_with = ?, behaviour_without = ?, behaviour_model = ?, behaviour_scenarios = ?, behaviour_source = ?,
             updated_at = ? WHERE id = ? AND current_version = ?`,
        ).bind(result.scoreWith, result.scoreWithout, model, Math.min(scenarios.length, SCENARIOS), source, done, job.skillId, job.versionDigest),
      ]);
      return msg.ack();
    }
    const evals = await readFile(env, job.versionDigest, "evals/evals.json");
    const plan = evals !== null ? planFromEvals(evals) : await generatePlan(ask, skillMd!);
    await env.DB.prepare("UPDATE test_runs SET plan = ? WHERE id = ?").bind(JSON.stringify(plan), job.runId).run();
    const { scoreWith, scoreWithout } = await runTest(ask, context.text, plan);
    const done = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE test_runs SET status = 'done', score_with = ?, score_without = ?, cost_usd = cost_usd + ?, finished_at = ? WHERE id = ?",
      ).bind(scoreWith, scoreWithout, spent, done, job.runId),
      // Only if this version is still current: a newer version starts unverified.
      env.DB.prepare(
        `UPDATE skills SET status = 'verified', score_with = ?, score_without = ?, score_model = ?, score_tasks = ?, updated_at = ?
         WHERE id = ? AND current_version = ?`,
      ).bind(scoreWith, scoreWithout, model, plan.tasks.length, done, job.skillId, job.versionDigest),
    ]);
    await refreshIndex(env, job.skillId);
    if (skill?.has_embodied === 1) await enqueueBehaviour(env, job.skillId, job.versionDigest);
    msg.ack();
  } catch (e) {
    const retry = e instanceof LlmError && e.retryable && msg.attempts < MAX_ATTEMPTS;
    // Mapped codes and our own messages only: never provider bodies or keys.
    console.error("test run failed", { runId: job.runId, error: e instanceof LlmError ? e.message : String((e as Error)?.message) });
    await env.DB.prepare("UPDATE test_runs SET status = ?, cost_usd = cost_usd + ?, finished_at = ? WHERE id = ?")
      .bind(retry ? "queued" : "failed", spent, new Date().toISOString(), job.runId)
      .run();
    if (retry) msg.retry({ delaySeconds: 60 });
    else msg.ack();
  }
}
