import { sha256Hex } from "../hub/ard/jcs";
import { callLlm, LlmError, type Usage } from "../lib/llm";
import { deferDelaySeconds, estimateCost, monthlyCap, spentThisMonth } from "../tests/budget";
import { catalogChanged, MAX_ATTEMPTS, MAX_OUTPUT_TOKENS, ORIGINS, planWithoutEvals, REFUSALS, UNAVAILABLE } from "../tests/consumer";
import { buildSkillContext, type FileReaders } from "../tests/context";
import { parseModelRef, projectKey, referenceFallbacks, referenceModels, type ModelRef } from "../tests/models";
import { TASKS, type Ask } from "../tests/plan";
import { runTest } from "../tests/run";
import { externalSkills, rawUrl, type ExternalSkill } from "./list";

// M29 (CR-10): measures one external skill on one reference model, with the hub's own method (tests/run.ts) and within
// the same monthly cap. Text test only; the author's evals are not used, so every external skill gets the same kind of
// tasks (independent, or generated from the skill when the verifier rejects them, labelled as such).
export type ExternalJob = { runId: string; externalId: string; version: string; model: string };
type JobMessage = Pick<Message<ExternalJob>, "body" | "attempts" | "ack" | "retry">;

export const isExternalJob = (v: unknown): v is ExternalJob => typeof v === "object" && v !== null && "externalId" in v;

const insertRun = (env: Env, job: ExternalJob) =>
  env.DB.prepare("INSERT OR IGNORE INTO external_runs (id, external_id, version, model, status, created_at) VALUES (?, ?, ?, ?, 'queued', ?)")
    .bind(job.runId, job.externalId, job.version, job.model, new Date().toISOString())
    .run();

// One job per reference model. A version with a run that is done or still pending on that model (or on its fallback) is
// left alone unless `force`, so asking twice never pays twice.
export async function enqueueExternal(env: Env, skill: ExternalSkill, force: boolean): Promise<string[]> {
  const runIds: string[] = [];
  for (const m of referenceModels(env)) {
    const known = await env.DB.prepare("SELECT 1 FROM external_runs WHERE external_id = ? AND version = ? AND model IN (?, ?) AND status <> 'failed' LIMIT 1")
      .bind(skill.id, skill.version, m.ref, referenceFallbacks(env).get(m.ref)?.ref ?? m.ref)
      .first();
    if (known && !force) continue;
    const job: ExternalJob = { runId: crypto.randomUUID(), externalId: skill.id, version: skill.version, model: m.ref };
    await env.TEST_JOBS.send(job);
    await insertRun(env, job);
    runIds.push(job.runId);
  }
  return runIds;
}

class ContentError extends Error {}

// Fetched per run, never stored. Anything but the pinned bytes stops the run: a score must be about the listed version.
async function readFiles(skill: ExternalSkill): Promise<FileReaders> {
  const readers: FileReaders = new Map();
  for (const f of skill.files) {
    const res = await fetch(rawUrl(skill, f.path), { redirect: "manual" });
    if (res.status === 429 || res.status >= 500) throw new Error(`source unavailable (${res.status})`);
    const bytes = res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
    if (!bytes || bytes.length !== f.size || (await sha256Hex(bytes)) !== f.sha256) throw new ContentError("the source no longer serves the listed content");
    const text = new TextDecoder().decode(bytes);
    readers.set(f.path, async () => text);
  }
  return readers;
}

export async function handleExternalJob(env: Env, msg: JobMessage): Promise<void> {
  const job = msg.body;
  await insertRun(env, job);
  const run = await env.DB.prepare("SELECT status FROM external_runs WHERE id = ?").bind(job.runId).first<{ status: string }>();
  if (run?.status === "done" || run?.status === "failed") return msg.ack(); // redelivery

  let spent = 0;
  // Replies cut at the output cap, recorded on the run as for our own tests (CR-8 follow-up).
  let cut = 0;
  const cutNote = () => (cut === 0 ? null : `${cut} repl${cut === 1 ? "y" : "ies"} cut at the ${MAX_OUTPUT_TOKENS}-token cap`);
  const finish = async (status: "failed" | "queued" | "deferred_cap", reason: string) => {
    await env.DB.prepare("UPDATE external_runs SET status = ?, reason = ?, cost_usd = cost_usd + ?, finished_at = ? WHERE id = ?")
      .bind(status, reason, spent, new Date().toISOString(), job.runId)
      .run();
  };
  const fail = async (reason: string) => {
    await finish("failed", reason);
    msg.ack();
  };

  const skill = externalSkills(env).find((s) => s.id === job.externalId && s.version === job.version);
  if (!skill) return fail("skipped: this version is no longer listed");
  let primary: ModelRef;
  try {
    primary = parseModelRef(job.model);
  } catch (e) {
    return fail((e as Error).message);
  }
  const fallback = referenceFallbacks(env).get(primary.ref);
  const refs = [primary, ...(fallback ? [fallback] : [])].filter((r) => projectKey(env, r.provider) !== null);
  if (refs.length === 0) return fail(`skipped: no project key for ${primary.provider}`);

  const notes: string[] = [];
  try {
    const files = await readFiles(skill);
    const skillMd = await files.get("SKILL.md")!();
    const context = await buildSkillContext(skillMd, files);
    for (const [i, ref] of refs.entries()) {
      const now = new Date();
      const estimate = estimateCost(ref.model, context.text.length, TASKS, ref.provider);
      if (estimate > monthlyCap(env)) return await fail("a run on this model could never fit under the monthly cap");
      if ((await spentThisMonth(env, now)) + spent + estimate > monthlyCap(env)) {
        await finish("deferred_cap", "waiting for next month's budget");
        await env.TEST_JOBS.send(job, { delaySeconds: deferDelaySeconds(now) });
        return msg.ack();
      }
      await env.DB.prepare("UPDATE external_runs SET status = 'running', model = ? WHERE id = ?").bind(ref.ref, job.runId).run();

      cut = 0; // a fallback starts the run over
      const tokens = { with: 0, without: 0 };
      const cred = { provider: ref.provider, apiKey: projectKey(env, ref.provider)! };
      const ask: Ask = async ({ meter, onTruncated, ...req }) => {
        try {
          const res: Usage & { text: string } = await callLlm(cred, { ...req, model: ref.model, maxTokens: Math.min(req.maxTokens, MAX_OUTPUT_TOKENS) });
          spent += res.costUsd;
          if (meter) tokens[meter] += res.inputTokens + res.outputTokens;
          if (res.truncated) {
            cut++;
            onTruncated?.();
          }
          return res.text;
        } catch (e) {
          if (e instanceof LlmError) spent += e.costUsd;
          throw e;
        }
      };
      try {
        const plan = await planWithoutEvals(ask, skill, skillMd, context.text);
        const res = await runTest(ask, context.text, plan);
        await env.DB.prepare(
          `UPDATE external_runs SET status = 'done', score_with = ?, score_without = ?, task_count = ?, task_origin = ?, skill_use = ?, tokens_with = ?,
             tokens_without = ?, plan = ?, reason = ?, cost_usd = cost_usd + ?, finished_at = ? WHERE id = ?`,
        )
          .bind(res.scoreWith, res.scoreWithout, plan.tasks.length, ORIGINS[plan.source], res.skillUse, tokens.with, tokens.without, JSON.stringify(plan),
            [...notes, res.skillUseNote, cutNote()].filter(Boolean).join("; ") || null, spent, new Date().toISOString(), job.runId)
          .run();
        await catalogChanged(env);
        return msg.ack();
      } catch (e) {
        // A provider that refuses or is unavailable: the whole run starts over on the same model elsewhere (CR-8), so a
        // score never mixes two providers.
        const moves = e instanceof LlmError && (REFUSALS.has(e.status) || UNAVAILABLE.has(e.status)) && i + 1 < refs.length;
        if (!moves) throw e;
        notes.push(`fallback from ${ref.ref}: ${e.code} (${e.status})`);
      }
    }
  } catch (e) {
    // Our own words and mapped codes only, never a provider body or skill text.
    const reason = e instanceof LlmError ? `provider error: ${e.code} (${e.status})` : `run error: ${String((e as Error)?.message ?? e).slice(0, 200)}`;
    const retry = !(e instanceof ContentError) && (!(e instanceof LlmError) || e.retryable) && msg.attempts < MAX_ATTEMPTS;
    if (!retry) return fail([...notes, reason, cutNote()].filter(Boolean).join("; "));
    // The row keeps the reference model: a retry starts from it again.
    await finish("queued", [reason, cutNote()].filter(Boolean).join("; "));
    msg.retry({ delaySeconds: 60 });
  }
}
