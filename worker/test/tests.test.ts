import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleTestJob, type TestJob } from "../src/tests/consumer";
import { fakeAiAndVectorize } from "./fakes";

const SKILL_MD = "---\nname: fry-an-egg\ndescription: Fry an egg.\nlicense: MIT\n---\n\n# Fry\nUse butter. SKILL_MARKER\n";
const ID = "cooking/fry-an-egg";

function b64(s: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(s)));
}

async function ingest(files: Record<string, string>): Promise<{ version: string; created: boolean }> {
  const body = JSON.stringify({
    id: ID,
    files: Object.entries(files).map(([path, c]) => ({ path, contentBase64: b64(c) })),
    provenance: { onBehalfOf: "simonediroma", sources: [] },
  });
  const res = await exports.default.fetch("http://x/admin/ingest", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer test-token" },
    body,
  });
  expect(res.status).toBe(200);
  return res.json();
}

type Call = { kind: "plan" | "run" | "judge"; body: { model: string; system?: string; messages: { content: string }[] }; headers: Headers };

// Fake Anthropic Messages API: with-skill runs pass every assertion, baseline runs pass the first only.
function fakeLlm(opts: { status?: number } = {}) {
  const calls: Call[] = [];
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    expect(String(input)).toBe("https://api.anthropic.com/v1/messages");
    const body = JSON.parse(String(init!.body)) as Call["body"];
    const prompt = body.messages[0]!.content;
    const kind: Call["kind"] = body.system?.includes("grader") ? "judge" : prompt.includes("test plan") ? "plan" : "run";
    calls.push({ kind, body, headers: new Headers(init!.headers) });
    if (opts.status) return new Response(`{"error":{"message":"secret-ish provider detail"}}`, { status: opts.status });
    let text: string;
    if (kind === "plan") {
      text = JSON.stringify({
        tasks: [1, 2, 3].map((n) => ({ prompt: `Task ${n}`, assertions: ["mentions butter", "has steps", "is short"] })),
      });
    } else if (kind === "run") {
      text = body.system ? "OUTPUT_WITH" : "OUTPUT_WITHOUT";
    } else {
      const all = prompt.includes("OUTPUT_WITH") && !prompt.includes("OUTPUT_WITHOUT");
      const n = (prompt.match(/^- /gm) ?? []).length;
      text = JSON.stringify({ results: Array.from({ length: n }, (_, i) => ({ passed: all || i === 0, evidence: "e" })) });
    }
    return Response.json({ content: [{ type: "text", text }], stop_reason: "end_turn", usage: { input_tokens: 1000, output_tokens: 200 } });
  });
  return { calls, spy };
}

function message(job: TestJob, attempts = 1) {
  return { body: job, attempts, ack: vi.fn(), retry: vi.fn() };
}

async function queuedJob(): Promise<TestJob> {
  const sent = vi.mocked(env.TEST_JOBS.send).mock.calls;
  return sent.at(-1)![0] as TestJob;
}

const run = (id: string) => env.DB.prepare("SELECT * FROM test_runs WHERE id = ?").bind(id).first<Record<string, unknown>>();
const skill = () => env.DB.prepare("SELECT * FROM skills WHERE id = ?").bind(ID).first<Record<string, unknown>>();

describe("measured tests", () => {
  beforeEach(async () => {
    fakeAiAndVectorize();
    vi.spyOn(env.VECTORIZE, "getByIds").mockResolvedValue([{ id: ID, values: [0.1], metadata: { status: "unverified" } }] as never);
    await env.DB.batch(
      ["test_runs", "skill_files", "skill_versions", "skills"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
    );
  });

  it("ingest enqueues one job per new version and records it as queued", async () => {
    const { version } = await ingest({ "SKILL.md": SKILL_MD });
    expect(env.TEST_JOBS.send).toHaveBeenCalledTimes(1);
    const job = await queuedJob();
    expect(job).toEqual({ runId: expect.any(String), skillId: ID, versionDigest: version, keyMode: "project" });
    expect(await run(job.runId)).toMatchObject({ status: "queued", model: "claude-haiku-5-5", key_mode: "project", cost_usd: 0 });

    await ingest({ "SKILL.md": SKILL_MD }); // identical content: no-op
    expect(env.TEST_JOBS.send).toHaveBeenCalledTimes(1);
  });

  it("without evals.json: generates a 3-task plan, runs with/without, verifies the skill", async () => {
    await ingest({ "SKILL.md": SKILL_MD });
    const job = await queuedJob();
    const { calls } = fakeLlm();
    const msg = message(job);
    await handleTestJob(env, msg);

    expect(msg.ack).toHaveBeenCalled();
    expect(calls.map((c) => c.kind)).toEqual(["plan", ...Array(3).fill(["run", "run", "judge", "judge"]).flat()]);
    for (const c of calls) {
      expect(c.body.model).toBe("claude-haiku-5-5");
      expect(c.headers.get("x-api-key")).toBe("sk-test-not-a-real-key");
    }
    const r = (await run(job.runId))!;
    expect(r).toMatchObject({ status: "done", score_with: 100, score_without: 33 });
    // 13 calls × (1000 in × $0.10/M + 200 out × $0.50/M)
    expect(r.cost_usd).toBeCloseTo(13 * (0.0001 + 0.0001), 8);
    expect(r.finished_at).toEqual(expect.any(String));
    const plan = JSON.parse(String(r.plan));
    expect(plan.source).toBe("generated");
    expect(plan.tasks).toHaveLength(3);
    expect(plan.tasks[0]).toEqual({ prompt: "Task 1", assertions: ["mentions butter", "has steps", "is short"] });

    expect(await skill()).toMatchObject({
      status: "verified",
      score_with: 100,
      score_without: 33,
      score_model: "claude-haiku-5-5",
      score_tasks: 3,
    });
    expect(env.VECTORIZE.upsert).toHaveBeenLastCalledWith([expect.objectContaining({ id: ID, metadata: { status: "verified" } })]);
  });

  it("skill text and outputs reach the model as delimited, untrusted data", async () => {
    await ingest({ "SKILL.md": SKILL_MD });
    const { calls } = fakeLlm();
    await handleTestJob(env, message(await queuedJob()));
    const withRun = calls.find((c) => c.kind === "run" && c.body.system)!;
    expect(withRun.body.system).toMatch(/<skill>[\s\S]*SKILL_MARKER[\s\S]*<\/skill>/);
    const judge = calls.find((c) => c.kind === "judge")!;
    expect(judge.body.system).toMatch(/untrusted/i);
    expect(judge.body.messages[0]!.content).toMatch(/<output>[\s\S]*OUTPUT_[\s\S]*<\/output>/);
  });

  it("CR-5: linked references/ reach the run with the skill and are recorded on the run", async () => {
    const md = SKILL_MD + "\nSee [physics](references/physics.md) and [gone](references/gone.md).\n";
    await ingest({ "SKILL.md": md, "references/physics.md": "PHYSICS_MARKER", "references/unlinked.md": "UNLINKED_MARKER" });
    const job = await queuedJob();
    const { calls } = fakeLlm();
    await handleTestJob(env, message(job));
    const withRun = calls.find((c) => c.kind === "run" && c.body.system)!;
    expect(withRun.body.system).toMatch(/<skill>[\s\S]*SKILL_MARKER[\s\S]*path: references\/physics.md[\s\S]*PHYSICS_MARKER[\s\S]*<\/skill>/);
    expect(withRun.body.system).not.toContain("UNLINKED_MARKER");
    expect(calls.filter((c) => c.kind === "run" && !c.body.system).every((c) => !JSON.stringify(c.body).includes("PHYSICS_MARKER"))).toBe(true);
    expect(JSON.parse(String((await run(job.runId))!.context_files))).toEqual({
      included: ["references/physics.md"],
      omitted: [{ path: "references/gone.md", reason: "missing" }],
    });
  });

  it("with evals/evals.json: uses its tasks, no plan generation", async () => {
    const evals = { skill_name: "fry-an-egg", evals: [{ id: 1, prompt: "Fry one egg", expectations: ["uses butter", "flips it"] }] };
    await ingest({ "SKILL.md": SKILL_MD, "evals/evals.json": JSON.stringify(evals) });
    const { calls } = fakeLlm();
    const job = await queuedJob();
    await handleTestJob(env, message(job));
    expect(calls.map((c) => c.kind)).toEqual(["run", "run", "judge", "judge"]);
    const r = (await run(job.runId))!;
    expect(JSON.parse(String(r.plan))).toEqual({ source: "evals", tasks: [{ prompt: "Fry one egg", assertions: ["uses butter", "flips it"] }] });
    expect(r).toMatchObject({ status: "done", score_with: 100, score_without: 50 });
    expect(await skill()).toMatchObject({ status: "verified", score_tasks: 1 });
  });

  it("invalid evals/evals.json: run failed, no LLM call", async () => {
    await ingest({ "SKILL.md": SKILL_MD, "evals/evals.json": '{"evals":[{"prompt":"no assertions"}]}' });
    const job = await queuedJob();
    const { spy } = fakeLlm();
    vi.spyOn(console, "error").mockImplementation(() => {});
    await handleTestJob(env, message(job));
    expect(spy).not.toHaveBeenCalled();
    expect(await run(job.runId)).toMatchObject({ status: "failed", cost_usd: 0 });
    expect(await skill()).toMatchObject({ status: "unverified" });
  });

  it("provider error: run failed, skill stays unverified, error body never logged", async () => {
    await ingest({ "SKILL.md": SKILL_MD });
    const job = await queuedJob();
    fakeLlm({ status: 400 });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const msg = message(job);
    await handleTestJob(env, msg);
    expect(msg.ack).toHaveBeenCalled();
    expect(msg.retry).not.toHaveBeenCalled();
    expect(await run(job.runId)).toMatchObject({ status: "failed", score_with: null });
    expect(await skill()).toMatchObject({ status: "unverified", score_with: null });
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).not.toContain("secret-ish");
    expect(logged).not.toContain("sk-test");
  });

  it("transient provider error (429) is retried, then failed after the last attempt", async () => {
    await ingest({ "SKILL.md": SKILL_MD });
    const job = await queuedJob();
    fakeLlm({ status: 429 });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const first = message(job, 1);
    await handleTestJob(env, first);
    expect(first.retry).toHaveBeenCalled();
    expect(await run(job.runId)).toMatchObject({ status: "queued" });

    const last = message(job, 4);
    await handleTestJob(env, last);
    expect(last.ack).toHaveBeenCalled();
    expect(await run(job.runId)).toMatchObject({ status: "failed" });
  });

  it("over the monthly cap: deferred_cap, re-enqueued with a delay, no LLM call", async () => {
    const { version } = await ingest({ "SKILL.md": SKILL_MD });
    const job = await queuedJob();
    const now = new Date().toISOString();
    const lastYear = new Date(Date.now() - 400 * 86400_000).toISOString();
    const spent = (id: string, cost: number, at: string) =>
      env.DB.prepare(
        "INSERT INTO test_runs (id, skill_id, version_digest, model, key_mode, status, cost_usd, created_at, finished_at) VALUES (?, ?, ?, 'm', 'project', 'done', ?, ?, ?)",
      ).bind(id, ID, version, cost, at, at);
    await env.DB.batch([spent("old", 500, lastYear), spent("this-month", 19.999, now)]);
    const { spy } = fakeLlm();
    const msg = message(job);
    await handleTestJob(env, msg);

    expect(spy).not.toHaveBeenCalled();
    expect(msg.ack).toHaveBeenCalled();
    expect(await run(job.runId)).toMatchObject({ status: "deferred_cap" });
    expect(env.TEST_JOBS.send).toHaveBeenLastCalledWith(job, { delaySeconds: expect.any(Number) });
    const delay = vi.mocked(env.TEST_JOBS.send).mock.lastCall![1]!.delaySeconds!;
    expect(delay).toBeGreaterThan(0);
    expect(delay).toBeLessThanOrEqual(43200);
  });

  it("under the cap (last month's spend does not count): runs", async () => {
    const { version } = await ingest({ "SKILL.md": SKILL_MD });
    const job = await queuedJob();
    const lastYear = new Date(Date.now() - 400 * 86400_000).toISOString();
    await env.DB.prepare(
      "INSERT INTO test_runs (id, skill_id, version_digest, model, key_mode, status, cost_usd, created_at, finished_at) VALUES ('old', ?, ?, 'm', 'project', 'done', 500, ?, ?)",
    )
      .bind(ID, version, lastYear, lastYear)
      .run();
    fakeLlm();
    await handleTestJob(env, message(job));
    expect(await run(job.runId)).toMatchObject({ status: "done" });
  });

  it("a superseded version is not tested; a finished run is not re-run on redelivery", async () => {
    await ingest({ "SKILL.md": SKILL_MD });
    const first = await queuedJob();
    await ingest({ "SKILL.md": SKILL_MD + "\nmore\n" });
    const { spy } = fakeLlm();
    await handleTestJob(env, message(first));
    expect(spy).not.toHaveBeenCalled();
    expect(await run(first.runId)).toMatchObject({ status: "failed" });

    const second = await queuedJob();
    await handleTestJob(env, message(second));
    const calls = spy.mock.calls.length;
    await handleTestJob(env, message(second));
    expect(spy.mock.calls.length).toBe(calls);
  });
});
