import { getSkill, getVersionFiles } from "../catalog/store";
import { callLlm, LlmError } from "../lib/llm";
import { deferDelaySeconds, estimateCost, monthlyCap, spentThisMonth } from "./budget";
import { generatePlan, planFromEvals, TASKS, type Ask } from "./plan";
import { runTest } from "./run";

export type TestJob = { runId: string; skillId: string; versionDigest: string; keyMode: "project" };
type JobMessage = Pick<Message<TestJob>, "body" | "attempts" | "ack" | "retry">;

const MAX_ATTEMPTS = 4; // wrangler.toml max_retries = 3

function insertRun(env: Env, job: TestJob) {
  return env.DB.prepare(
    `INSERT OR IGNORE INTO test_runs (id, skill_id, version_digest, model, key_mode, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'queued', ?)`,
  )
    .bind(job.runId, job.skillId, job.versionDigest, env.TEST_MODEL, job.keyMode, new Date().toISOString())
    .run();
}

// Enqueue before recording: if the send fails no row exists, so the next ingest of this version enqueues again.
export async function enqueueTestIfNew(env: Env, skillId: string, versionDigest: string): Promise<void> {
  const known = await env.DB.prepare("SELECT 1 FROM test_runs WHERE version_digest = ? LIMIT 1").bind(versionDigest).first();
  if (known) return;
  const job: TestJob = { runId: crypto.randomUUID(), skillId, versionDigest, keyMode: "project" };
  await env.TEST_JOBS.send(job);
  await insertRun(env, job);
}

async function readFile(env: Env, digest: string, path: string): Promise<string | null> {
  const file = (await getVersionFiles(env, digest)).find((f) => f.path === path);
  if (!file) return null;
  const obj = await env.SKILL_FILES.get(`files/${file.sha256}`);
  if (!obj) throw new Error(`missing R2 object for ${path}`);
  return obj.text();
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
  const run = await env.DB.prepare("SELECT status FROM test_runs WHERE id = ?").bind(job.runId).first<{ status: string }>();
  if (run?.status === "done" || run?.status === "failed") return msg.ack(); // redelivery

  const skill = await getSkill(env, job.skillId);
  const skillMd = skill?.current_version === job.versionDigest ? await readFile(env, job.versionDigest, "SKILL.md") : null;
  const model = env.TEST_MODEL;
  const now = new Date();
  // Superseded version, or a test that could never fit under the cap.
  if (skillMd === null || estimateCost(model, skillMd.length, TASKS) > monthlyCap(env)) {
    await env.DB.prepare("UPDATE test_runs SET status = 'failed', finished_at = ? WHERE id = ?").bind(now.toISOString(), job.runId).run();
    return msg.ack();
  }
  if ((await spentThisMonth(env, now)) + estimateCost(model, skillMd.length, TASKS) > monthlyCap(env)) {
    await setStatus(env, job.runId, "deferred_cap");
    await env.TEST_JOBS.send(job, { delaySeconds: deferDelaySeconds(now) });
    return msg.ack();
  }

  await setStatus(env, job.runId, "running");
  let spent = 0;
  const ask: Ask = async (req) => {
    try {
      const res = await callLlm(env.ANTHROPIC_API_KEY, { ...req, model });
      spent += res.costUsd;
      return res.text;
    } catch (e) {
      if (e instanceof LlmError) spent += e.costUsd;
      throw e;
    }
  };

  try {
    const evals = await readFile(env, job.versionDigest, "evals/evals.json");
    const plan = evals !== null ? planFromEvals(evals) : await generatePlan(ask, skillMd);
    await env.DB.prepare("UPDATE test_runs SET plan = ? WHERE id = ?").bind(JSON.stringify(plan), job.runId).run();
    const { scoreWith, scoreWithout } = await runTest(ask, skillMd, plan);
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
