import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { scoreCells, scoreLine, type Score } from "../src/catalog/scores";
import { handleTestJob, MAX_OUTPUT_TOKENS, type TestJob } from "../src/tests/consumer";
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

type Call = {
  kind: "plan" | "independent" | "verify" | "run" | "judge" | "use";
  url: string;
  body: { model: string; system?: string; messages: { role?: string; content: string }[] };
  headers: Headers;
};
const OPENAI_URL = "https://api.openai.com/v1/chat/completions";
const NVIDIA_URL = "https://integrate.api.nvidia.com/v1/chat/completions";
const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const CHAT_URLS = [OPENAI_URL, NVIDIA_URL, OPENROUTER_URL];

// Fake Anthropic Messages API (and OpenAI-shaped Chat Completions: OpenAI, NVIDIA, OpenRouter): with-skill runs pass
// every assertion, baseline runs pass the first only. statusFor fails chosen calls (n = 0-based count per URL).
function fakeLlm(
  opts: {
    status?: number;
    rejectAll?: boolean;
    useInvalid?: boolean;
    planInvalid?: boolean;
    truncate?: (kind: Call["kind"]) => boolean;
    statusFor?: (url: string, n: number) => number | undefined;
  } = {},
) {
  const calls: Call[] = [];
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    expect(["https://api.anthropic.com/v1/messages", ...CHAT_URLS]).toContain(url);
    const failWith = opts.statusFor?.(url, calls.filter((c) => c.url === url).length);
    if (failWith) {
      calls.push({ kind: "run", url, body: JSON.parse(String(init!.body)), headers: new Headers(init!.headers) });
      return new Response(`{"error":{"message":"secret-ish provider detail"}}`, { status: failWith });
    }
    const body = JSON.parse(String(init!.body)) as Call["body"];
    if (CHAT_URLS.includes(url)) {
      const sys = body.messages.find((m) => m.role === "system");
      body.system = sys?.content;
      body.messages = body.messages.filter((m) => m.role !== "system");
    }
    const prompt = body.messages[0]!.content;
    const kind: Call["kind"] = body.system?.includes("strict reviewer")
      ? "verify"
      : prompt.includes("in the area below")
        ? "independent"
        : body.system?.includes("follows an agent skill")
          ? "use"
          : body.system?.includes("grader")
            ? "judge"
            : prompt.includes("test plan")
              ? "plan"
              : "run";
    calls.push({ kind, url, body, headers: new Headers(init!.headers) });
    if (opts.status) return new Response(`{"error":{"message":"secret-ish provider detail"}}`, { status: opts.status });
    let text: string;
    if ((kind === "independent" || kind === "plan") && opts.planInvalid) {
      text = ""; // a reasoning model that spent its whole output on thinking
    } else if (kind === "independent") {
      text = JSON.stringify({ tasks: [1, 2, 3, 4, 5].map((n) => ({ prompt: `Indep ${n}`, assertions: ["mentions butter", "has steps", "is short"] })) });
    } else if (kind === "verify") {
      text = JSON.stringify({ results: [1, 2, 3, 4, 5].map((n) => ({ verbatim: opts.rejectAll || n === 1, checkable: true })) });
    } else if (kind === "plan") {
      text = JSON.stringify({
        tasks: [1, 2, 3].map((n) => ({ prompt: `Task ${n}`, assertions: ["mentions butter", "has steps", "is short"] })),
      });
    } else if (kind === "run") {
      text = body.system ? "OUTPUT_WITH" : "OUTPUT_WITHOUT";
    } else if (kind === "use" && opts.useInvalid) {
      text = "SECRET_GRADER_TEXT not json";
    } else if (kind === "use") {
      text = JSON.stringify({ steps: [{ step: "use butter", followed: true }, { step: "flip", followed: false }] });
    } else {
      const all = prompt.includes("OUTPUT_WITH") && !prompt.includes("OUTPUT_WITHOUT");
      const n = (prompt.match(/^- /gm) ?? []).length;
      text = JSON.stringify({ results: Array.from({ length: n }, (_, i) => ({ passed: all || i === 0, evidence: "e" })) });
    }
    const cut = opts.truncate?.(kind) ?? false;
    if (CHAT_URLS.includes(url)) {
      return Response.json({ choices: [{ message: { content: text }, finish_reason: cut ? "length" : "stop" }], usage: { prompt_tokens: 1000, completion_tokens: 200 } });
    }
    return Response.json({ content: [{ type: "text", text }], stop_reason: cut ? "max_tokens" : "end_turn", usage: { input_tokens: 1000, output_tokens: 200 } });
  });
  return { calls, spy };
}

function message(job: TestJob, attempts = 1) {
  return { body: job, attempts, ack: vi.fn(), retry: vi.fn() };
}

// The job of the first reference model (Anthropic): the test env has no OPENAI_API_KEY.
async function queuedJob(): Promise<TestJob> {
  const sent = vi.mocked(env.TEST_JOBS.send).mock.calls.map((c) => c[0] as TestJob);
  return sent.filter((j) => j.model === "anthropic:claude-haiku-5-5").at(-1)!;
}

// Scores of the current version (what every surface shows).
const score = () =>
  env.DB.prepare(
    "SELECT sc.* FROM skill_scores sc JOIN skills s ON s.id = sc.skill_id AND s.current_version = sc.version_digest WHERE sc.skill_id = ? AND sc.kind = 'text'",
  )
    .bind(ID)
    .all<Record<string, unknown>>();

const run = (id: string) => env.DB.prepare("SELECT * FROM test_runs WHERE id = ?").bind(id).first<Record<string, unknown>>();
const skill = () => env.DB.prepare("SELECT * FROM skills WHERE id = ?").bind(ID).first<Record<string, unknown>>();

describe("measured tests", () => {
  beforeEach(async () => {
    fakeAiAndVectorize();
    vi.spyOn(env.VECTORIZE, "getByIds").mockResolvedValue([{ id: ID, values: [0.1], metadata: { status: "unverified" } }] as never);
    await env.DB.batch(
      ["skill_scores", "test_runs", "skill_files", "skill_versions", "skills"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
    );
  });

  it("ingest enqueues one job per model of the reference set and records each as queued", async () => {
    const { version } = await ingest({ "SKILL.md": SKILL_MD });
    const jobs = vi.mocked(env.TEST_JOBS.send).mock.calls.map((c) => c[0] as TestJob);
    expect(jobs).toEqual(
      ["anthropic:claude-haiku-5-5", "openai:gpt-5-mini"].map((model) => ({
        runId: expect.any(String),
        skillId: ID,
        versionDigest: version,
        keyMode: "project",
        model,
      })),
    );
    for (const job of jobs) expect(await run(job.runId)).toMatchObject({ status: "queued", model: job.model, key_mode: "project", cost_usd: 0 });

    await ingest({ "SKILL.md": SKILL_MD }); // identical content: no-op
    expect(env.TEST_JOBS.send).toHaveBeenCalledTimes(2);
  });

  it("without evals.json: independent tasks from description + category, verified; runs with/without, verifies the skill", async () => {
    await ingest({ "SKILL.md": SKILL_MD });
    const job = await queuedJob();
    const { calls } = fakeLlm();
    const msg = message(job);
    await handleTestJob(env, msg);

    expect(msg.ack).toHaveBeenCalled();
    expect(calls.map((c) => c.kind)).toEqual(["independent", "verify", ...Array(3).fill(["run", "run", "judge", "judge", "use"]).flat()]);
    // The generator never sees the body; the verifier does, as untrusted data.
    expect(calls[0]!.body.messages[0]!.content).not.toContain("SKILL_MARKER");
    expect(calls[0]!.body.messages[0]!.content).toMatch(/<category>\ncooking\n<\/category>[\s\S]*Fry an egg\./);
    expect(calls[1]!.body.messages[0]!.content).toContain("SKILL_MARKER");
    for (const c of calls) {
      expect(c.body.model).toBe("claude-haiku-5-5");
      expect(c.headers.get("x-api-key")).toBe("sk-test-not-a-real-key");
    }
    const r = (await run(job.runId))!;
    expect(r).toMatchObject({ status: "done", score_with: 100, score_without: 33, task_origin: "generated-independent", skill_use: 0.5 });
    // 17 calls × (1000 in × $0.10/M + 200 out × $0.50/M): the verifier is metered like any call
    expect(r.cost_usd).toBeCloseTo(17 * (0.0001 + 0.0001), 8);
    expect(r).toMatchObject({ tokens_in: 17 * 1000, tokens_out: 17 * 200, model: "anthropic:claude-haiku-5-5" });
    expect(r.finished_at).toEqual(expect.any(String));
    const plan = JSON.parse(String(r.plan));
    expect(plan).toMatchObject({ source: "independent", material: "description+category", rejected: [{ prompt: "Indep 1", reason: "answered verbatim by the skill" }] });
    expect(plan.tasks.map((t: { prompt: string }) => t.prompt)).toEqual(["Indep 2", "Indep 3", "Indep 4"]);

    expect(await skill()).toMatchObject({ status: "verified", score_with: null }); // legacy columns retired (M16)
    // Tokens with / without = the 3 agent runs each side (judge and skill-use calls excluded).
    expect((await score()).results).toEqual([
      {
        skill_id: ID,
        version_digest: job.versionDigest,
        model: "anthropic:claude-haiku-5-5",
        kind: "text",
        score_with: 100,
        score_without: 33,
        task_count: 3,
        task_origin: "generated-independent",
        skill_use: 0.5,
        tokens_with: 3 * 1200,
        tokens_without: 3 * 1200,
        run_id: job.runId,
        measured_at: expect.any(String),
        // M17: suite columns stay NULL on scores that are not from a suite.
        runs: null,
        with_low: null,
        with_high: null,
        without_low: null,
        without_high: null,
        pass_all_with: null,
        pass_all_without: null,
      },
    ]);
    expect(env.VECTORIZE.upsert).toHaveBeenLastCalledWith([expect.objectContaining({ id: ID, metadata: { status: "verified" } })]);
  });

  it("when the verifier rejects every independent task, falls back to tasks from the skill, labelled and with the reason", async () => {
    await ingest({ "SKILL.md": SKILL_MD });
    const job = await queuedJob();
    const { calls } = fakeLlm({ rejectAll: true });
    await handleTestJob(env, message(job));
    expect(calls.slice(0, 3).map((c) => c.kind)).toEqual(["independent", "verify", "plan"]);
    const r = (await run(job.runId))!;
    expect(r).toMatchObject({ status: "done", task_origin: "generated-from-skill" });
    expect(JSON.parse(String(r.plan))).toMatchObject({ source: "generated", independentFailed: "only 0 independent tasks passed the verifier" });
  });

  it("an invalid skill-use reply after the retry keeps the run and its score; skill use is not measured, with our reason", async () => {
    const evals = { evals: [{ prompt: "Fry one egg", expectations: ["uses butter", "flips it"] }] };
    await ingest({ "SKILL.md": SKILL_MD, "evals/evals.json": JSON.stringify(evals) });
    const job = await queuedJob();
    const { calls } = fakeLlm({ useInvalid: true });
    await handleTestJob(env, message(job));
    expect(calls.map((c) => c.kind)).toEqual(["run", "run", "judge", "judge", "use", "use"]);
    const r = (await run(job.runId))!;
    expect(r).toMatchObject({ status: "done", score_with: 100, score_without: 50, skill_use: null });
    expect(r.reason).toBe("skill use not measured for 1 of 1: reply invalid (no JSON)");
    expect(r.cost_usd).toBeCloseTo(6 * (0.0001 + 0.0001), 8); // both skill-use attempts metered
    expect((await score()).results).toMatchObject([{ score_with: 100, skill_use: null }]);
    expect(await skill()).toMatchObject({ status: "verified" });
  });

  it("the independent-task verifier reads the same context as the run (SKILL.md + linked references)", async () => {
    const md = SKILL_MD + "\nSee [physics](references/physics.md).\n";
    await ingest({ "SKILL.md": md, "references/physics.md": "PHYSICS_MARKER" });
    const { calls } = fakeLlm();
    await handleTestJob(env, message(await queuedJob()));
    const verify = calls.find((c) => c.kind === "verify")!;
    expect(verify.body.messages[0]!.content).toMatch(/<skill>[\s\S]*SKILL_MARKER[\s\S]*PHYSICS_MARKER[\s\S]*<\/skill>/);
    expect(calls.find((c) => c.kind === "independent")!.body.messages[0]!.content).not.toContain("PHYSICS_MARKER");
  });

  it("a version that becomes current again (A → B → A) is verified again with its own scores, without a new run", async () => {
    const a = await ingest({ "SKILL.md": SKILL_MD });
    fakeLlm();
    await handleTestJob(env, message(await queuedJob()));
    await ingest({ "SKILL.md": SKILL_MD + "\nv2\n" });
    expect(await skill()).toMatchObject({ status: "unverified" });
    expect((await score()).results).toEqual([]); // B has no score yet
    const sends = vi.mocked(env.TEST_JOBS.send).mock.calls.length;
    await ingest({ "SKILL.md": SKILL_MD });
    expect(vi.mocked(env.TEST_JOBS.send).mock.calls.length).toBe(sends);
    expect(await skill()).toMatchObject({ status: "verified", current_version: a.version });
    expect((await score()).results).toMatchObject([{ version_digest: a.version, score_with: 100 }]);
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
    expect(calls.map((c) => c.kind)).toEqual(["run", "run", "judge", "judge", "use"]);
    const r = (await run(job.runId))!;
    expect(JSON.parse(String(r.plan))).toEqual({ source: "evals", tasks: [{ prompt: "Fry one egg", assertions: ["uses butter", "flips it"] }] });
    expect(r).toMatchObject({ status: "done", score_with: 100, score_without: 50, task_origin: "author" });
    expect(await skill()).toMatchObject({ status: "verified" });
    expect((await score()).results).toMatchObject([{ task_count: 1, task_origin: "author" }]);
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
    expect(await run(job.runId)).toMatchObject({ status: "failed", score_with: null, reason: "anthropic error: provider_error (400)" });
    expect(await skill()).toMatchObject({ status: "unverified" });
    expect((await score()).results).toEqual([]);
    const logged = JSON.stringify(log.mock.calls);
    expect(logged).not.toContain("secret-ish");
    expect(logged).not.toContain("sk-test");
  });

  it("a run that fails outside the provider (unusable plan) still records our reason", async () => {
    await ingest({ "SKILL.md": SKILL_MD });
    const job = await queuedJob();
    fakeLlm({ planInvalid: true });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const msg = message(job);
    await handleTestJob(env, msg);
    expect(msg.ack).toHaveBeenCalled();
    expect(await run(job.runId)).toMatchObject({ status: "failed", reason: "run error: generated plan is invalid: plan has no JSON" });
  });

  it("a plan cut at the token cap says so; replies cut at the cap are recorded on the run, never read as a model error", async () => {
    await ingest({ "SKILL.md": SKILL_MD });
    const job = await queuedJob();
    fakeLlm({ planInvalid: true, truncate: (kind) => kind === "plan" || kind === "independent" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await handleTestJob(env, message(job));
    expect(await run(job.runId)).toMatchObject({
      status: "failed",
      reason: `run error: generated plan is invalid: plan truncated at max tokens; 3 replies cut at the ${MAX_OUTPUT_TOKENS}-token cap`,
    });
  });

  it("a finished run whose answers were cut at the cap keeps its score and records how many replies were cut", async () => {
    await ingest({ "SKILL.md": SKILL_MD });
    const job = await queuedJob();
    fakeLlm({ truncate: (kind) => kind === "run" });
    await handleTestJob(env, message(job));
    expect(await run(job.runId)).toMatchObject({ status: "done", reason: `6 replies cut at the ${MAX_OUTPUT_TOKENS}-token cap` });
  });

  it("every provider call of a text run is capped at MAX_OUTPUT_TOKENS, the same on every provider", async () => {
    expect(MAX_OUTPUT_TOKENS).toBe(2000);
    await ingest({ "SKILL.md": SKILL_MD });
    const { calls } = fakeLlm();
    for (const job of vi.mocked(env.TEST_JOBS.send).mock.calls.map((c) => c[0] as TestJob)) {
      await handleTestJob(Object.create(env, { OPENAI_API_KEY: { value: "sk-openai-test" } }) as Env, message(job));
    }
    expect(new Set(calls.map((c) => c.url)).size).toBe(2);
    expect(new Set(calls.map((c) => c.kind))).toEqual(new Set(["independent", "verify", "run", "judge", "use"]));
    const caps = calls.map((c) => (c.body as unknown as { max_tokens?: number; max_completion_tokens?: number }));
    expect(caps.every((b) => (b.max_tokens ?? b.max_completion_tokens)! <= MAX_OUTPUT_TOKENS)).toBe(true);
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
    expect(await run(first.runId)).toMatchObject({ status: "failed", reason: "skipped: this version is no longer current" });

    const second = await queuedJob();
    await handleTestJob(env, message(second));
    const calls = spy.mock.calls.length;
    await handleTestJob(env, message(second));
    expect(spy.mock.calls.length).toBe(calls);
  });

  // CR-7: per-model runs.
  const jobs = () => vi.mocked(env.TEST_JOBS.send).mock.calls.map((c) => c[0] as TestJob);
  // defineProperty, not assignment: assigning through the env proxy would set the key for every later test.
  const withOpenAiKey = () => Object.create(env, { OPENAI_API_KEY: { value: "sk-openai-test" } }) as Env;

  it("each model of the set runs on its own provider key and gets its own score row", async () => {
    await ingest({ "SKILL.md": SKILL_MD });
    const { calls } = fakeLlm();
    const e = withOpenAiKey();
    for (const job of jobs()) await handleTestJob(e, message(job));
    expect(calls.filter((c) => c.url === OPENAI_URL).every((c) => c.headers.get("authorization") === "Bearer sk-openai-test")).toBe(true);
    expect(calls.filter((c) => c.url === OPENAI_URL).every((c) => c.body.model === "gpt-5-mini")).toBe(true);
    const rows = (await score()).results;
    expect(rows.map((r) => [r.model, r.score_with, r.score_without])).toEqual([
      ["anthropic:claude-haiku-5-5", 100, 33],
      ["openai:gpt-5-mini", 100, 33],
    ]);
    const openaiRun = (await run(jobs()[1]!.runId))!;
    // 17 calls × (1000 × $0.25/M + 200 × $2/M)
    expect(openaiRun.cost_usd).toBeCloseTo(17 * (0.00025 + 0.0004), 8);
  });

  it("a provider without its project key is skipped with a recorded reason; the others still run", async () => {
    await ingest({ "SKILL.md": SKILL_MD });
    const { calls } = fakeLlm();
    const [haiku, gpt] = jobs();
    const msg = message(gpt!);
    await handleTestJob(env, msg);
    expect(msg.ack).toHaveBeenCalled();
    expect(calls).toHaveLength(0);
    expect(await run(gpt!.runId)).toMatchObject({ status: "failed", reason: "skipped: no project key for openai", cost_usd: 0 });
    await handleTestJob(env, message(haiku!));
    expect(await run(haiku!.runId)).toMatchObject({ status: "done" });
    expect(await skill()).toMatchObject({ status: "verified" });
  });

  it("a model without a price is rejected when its run starts, never run unmetered", async () => {
    const { version } = await ingest({ "SKILL.md": SKILL_MD });
    const { spy } = fakeLlm();
    const job: TestJob = { runId: "r-unpriced", skillId: ID, versionDigest: version, keyMode: "project", model: "openrouter:some/open-weight" };
    await handleTestJob(env, message(job));
    expect(spy).not.toHaveBeenCalled();
    expect(await run("r-unpriced")).toMatchObject({ status: "failed", reason: "no price for openrouter:some/open-weight" });
  });

  it("a job queued before M16 (no model) runs on the Anthropic TEST_MODEL", async () => {
    const { version } = await ingest({ "SKILL.md": SKILL_MD });
    fakeLlm();
    await handleTestJob(env, message({ runId: "r-legacy", skillId: ID, versionDigest: version, keyMode: "project" }));
    expect(await run("r-legacy")).toMatchObject({ status: "done", model: "anthropic:claude-haiku-5-5" });
  });

  it("over the cap mid-set: the remaining model waits, the finished model keeps its score", async () => {
    await ingest({ "SKILL.md": SKILL_MD });
    fakeLlm();
    const e = withOpenAiKey();
    const [haiku, gpt] = jobs();
    await handleTestJob(e, message(haiku!));
    const now = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO test_runs (id, skill_id, version_digest, model, key_mode, status, cost_usd, created_at, finished_at) VALUES ('spent', ?, ?, 'm', 'project', 'done', 19.999, ?, ?)",
    )
      .bind(ID, haiku!.versionDigest, now, now)
      .run();
    await handleTestJob(e, message(gpt!));
    expect(await run(gpt!.runId)).toMatchObject({ status: "deferred_cap" });
    expect(env.TEST_JOBS.send).toHaveBeenLastCalledWith(gpt, { delaySeconds: expect.any(Number) });
    expect((await score()).results.map((r) => r.model)).toEqual(["anthropic:claude-haiku-5-5"]);
    expect(await skill()).toMatchObject({ status: "verified" });
  });

  it("a new current version shows none of the previous version's scores and is unverified", async () => {
    await ingest({ "SKILL.md": SKILL_MD });
    fakeLlm();
    await handleTestJob(env, message(await queuedJob()));
    expect((await score()).results).toHaveLength(1);
    await ingest({ "SKILL.md": SKILL_MD + "\nv2\n" });
    expect((await score()).results).toEqual([]);
    expect(await skill()).toMatchObject({ status: "unverified" });
  });
});

describe("open-weight reference set on NVIDIA, OpenRouter fallback (CR-8)", () => {
  const QWEN = "nvidia:qwen/qwen4-35b-a3b";
  const QWEN_OR = "openrouter:qwen/qwen4-35b-a3b";
  const PUBLIC_FALLBACKS = `${QWEN}=${QWEN_OR},nvidia:z-ai/glm-5.3-flash=openrouter:z-ai/glm-5.3-flash`;
  // The public set and its fallbacks (as in wrangler.toml), with the project keys each test gives.
  const openEnv = (keys: { NVIDIA_API_KEY?: string; OPENROUTER_API_KEY?: string }, fallbacks = PUBLIC_FALLBACKS) =>
    Object.create(env, {
      REFERENCE_MODELS: { value: `${QWEN},nvidia:z-ai/glm-5.3-flash` },
      REFERENCE_FALLBACKS: { value: fallbacks },
      ...Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, { value: v }])),
    }) as Env;
  const KEYS = { NVIDIA_API_KEY: "nvapi-secret-test", OPENROUTER_API_KEY: "sk-or-secret-test" };
  const sent = () => vi.mocked(env.TEST_JOBS.send).mock.calls.map((c) => c[0] as TestJob);
  let job: TestJob;

  beforeEach(async () => {
    fakeAiAndVectorize();
    vi.spyOn(env.VECTORIZE, "getByIds").mockResolvedValue([]);
    await env.DB.batch(["skill_scores", "test_runs", "skill_files", "skill_versions", "skills"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
    const { version } = await ingest({ "SKILL.md": SKILL_MD });
    vi.mocked(env.TEST_JOBS.send).mockClear();
    job = { runId: "r-qwen", skillId: ID, versionDigest: version, keyMode: "project", model: QWEN };
  });

  // Runs the job, then the fallback job it queued (its own run row), if any.
  async function runWithFallback(e: Env) {
    const msg = message(job);
    await handleTestJob(e, msg);
    expect(msg.ack).toHaveBeenCalled();
    const next = sent().find((j) => j.fallback?.fromRunId === job.runId);
    if (next) await handleTestJob(e, message(next));
    return next;
  }

  it("NVIDIA answers: the score is recorded under the nvidia ref, metered at the free-tier price", async () => {
    const { calls } = fakeLlm();
    await runWithFallback(openEnv(KEYS));
    expect(calls.every((c) => c.url === NVIDIA_URL && c.headers.get("authorization") === "Bearer nvapi-secret-test")).toBe(true);
    expect(calls.every((c) => c.body.model === "qwen/qwen4-35b-a3b")).toBe(true);
    expect(await run(job.runId)).toMatchObject({ status: "done", model: QWEN, cost_usd: 0, reason: null });
    expect((await score()).results.map((r) => r.model)).toEqual([QWEN]);
    expect(sent()).toEqual([]);
  });

  it.each([401, 403, 404])("NVIDIA refuses (%i): the whole run starts over on the OpenRouter ref, recorded under it with the reason", async (status) => {
    const { calls } = fakeLlm({ statusFor: (url, n) => (url === NVIDIA_URL && n === 0 ? status : undefined) });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const next = (await runWithFallback(openEnv(KEYS)))!;
    expect(next).toEqual({
      ...job,
      runId: expect.not.stringMatching(job.runId),
      model: QWEN_OR,
      fallback: { from: QWEN, fromRunId: job.runId, reason: `fallback from ${QWEN}: nvidia refused (${status})` },
    });
    expect(calls.filter((c) => c.url === NVIDIA_URL)).toHaveLength(1);
    expect(calls.filter((c) => c.url === OPENROUTER_URL).every((c) => c.headers.get("authorization") === "Bearer sk-or-secret-test")).toBe(true);
    expect(await run(job.runId)).toMatchObject({ status: "failed", model: QWEN, reason: `nvidia refused (${status})` });
    const row = (await run(next.runId))!;
    expect(row).toMatchObject({ status: "done", model: QWEN_OR, reason: `fallback from ${QWEN}: nvidia refused (${status})` });
    // OpenRouter is paid: 17 calls × (1000 × $0.02/M + 200 × $0.15/M)
    expect(row.cost_usd).toBeCloseTo(17 * (0.00002 + 0.00003), 8);
    expect((await score()).results.map((r) => r.model)).toEqual([QWEN_OR]);
    expect(JSON.stringify(row)).not.toMatch(/secret/);
  });

  it("a refusal mid-run never mixes providers: the plan and every answer come from OpenRouter", async () => {
    const { calls } = fakeLlm({ statusFor: (url, n) => (url === NVIDIA_URL && n === 3 ? 403 : undefined) });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const next = (await runWithFallback(openEnv(KEYS)))!;
    const after = calls.slice(calls.findIndex((c) => c.url === OPENROUTER_URL));
    expect(after.every((c) => c.url === OPENROUTER_URL)).toBe(true);
    expect(after.map((c) => c.kind)).toContain("independent");
    // Each provider's usage on its own row: 3 NVIDIA answers before the refusal, 17 on OpenRouter.
    expect(await run(job.runId)).toMatchObject({ status: "failed", model: QWEN, tokens_in: 3000, tokens_out: 600, cost_usd: 0 });
    const row = (await run(next.runId))!;
    expect(row).toMatchObject({ status: "done", model: QWEN_OR, tokens_in: 17000, tokens_out: 3400 });
    expect(row.cost_usd).toBeCloseTo(17 * (0.00002 + 0.00003), 8);
  });

  it("while the fallback waits, the refused run is finished and the fallback run is queued, not finished", async () => {
    fakeLlm({ statusFor: (url) => (url === NVIDIA_URL ? 403 : undefined) });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await handleTestJob(openEnv(KEYS), message(job));
    const next = sent().find((j) => j.fallback?.fromRunId === job.runId)!;
    expect(await run(job.runId)).toMatchObject({ status: "failed", model: QWEN, finished_at: expect.any(String) });
    expect(await run(next.runId)).toMatchObject({ status: "queued", model: QWEN_OR, finished_at: null, key_mode: "project" });
  });

  it("any other provider error records a reason too (e.g. 402 when trial credits end), without a fallback", async () => {
    fakeLlm({ statusFor: (url) => (url === NVIDIA_URL ? 402 : undefined) });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const msg = message(job);
    await handleTestJob(openEnv(KEYS), msg);
    expect(sent()).toEqual([]);
    expect(await run(job.runId)).toMatchObject({ status: "failed", reason: "nvidia error: provider_error (402)" });
  });

  it("429: one metered retry on NVIDIA first; a second 429 falls back", async () => {
    const { calls } = fakeLlm({ statusFor: (url, n) => (url === NVIDIA_URL && n < 2 ? 429 : undefined) });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const next = (await runWithFallback(openEnv(KEYS)))!;
    expect(calls.filter((c) => c.url === NVIDIA_URL)).toHaveLength(2);
    expect(await run(job.runId)).toMatchObject({ status: "failed", reason: "nvidia refused (429)" });
    expect(await run(next.runId)).toMatchObject({ status: "done", model: QWEN_OR, reason: `fallback from ${QWEN}: nvidia refused (429)` });
  });

  it.each([524, 504, 408])("NVIDIA times out (%i) twice: unavailable, the run starts over on the OpenRouter ref", async (status) => {
    const { calls } = fakeLlm({ statusFor: (url, n) => (url === NVIDIA_URL && n < 2 ? status : undefined) });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const msg = message(job);
    await handleTestJob(openEnv(KEYS), msg);
    expect(msg.retry).not.toHaveBeenCalled();
    const next = sent().find((j) => j.fallback?.fromRunId === job.runId)!;
    await handleTestJob(openEnv(KEYS), message(next));
    expect(calls.filter((c) => c.url === NVIDIA_URL)).toHaveLength(2);
    expect(await run(job.runId)).toMatchObject({ status: "failed", model: QWEN, reason: `nvidia unavailable (${status})` });
    expect(await run(next.runId)).toMatchObject({ status: "done", model: QWEN_OR, reason: `fallback from ${QWEN}: nvidia unavailable (${status})` });
  });

  it("a timeout once: the retry answers and the run stays on NVIDIA", async () => {
    fakeLlm({ statusFor: (url, n) => (url === NVIDIA_URL && n === 0 ? 524 : undefined) });
    await runWithFallback(openEnv(KEYS));
    expect(await run(job.runId)).toMatchObject({ status: "done", model: QWEN, reason: null });
    expect(sent()).toEqual([]);
  });

  it("a timeout without a fallback keeps the queue's retries, then fails with the reason", async () => {
    fakeLlm({ statusFor: (url) => (url === NVIDIA_URL ? 524 : undefined) });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const first = message(job);
    await handleTestJob(openEnv(KEYS, ""), first);
    expect(first.retry).toHaveBeenCalled();
    const last = { ...message(job), attempts: 4 };
    await handleTestJob(openEnv(KEYS, ""), last);
    expect(await run(job.runId)).toMatchObject({ status: "failed", reason: "nvidia error: provider_error (524)" });
  });

  it("429 once: the retry answers and the run stays on NVIDIA", async () => {
    fakeLlm({ statusFor: (url, n) => (url === NVIDIA_URL && n === 0 ? 429 : undefined) });
    await runWithFallback(openEnv(KEYS));
    expect(await run(job.runId)).toMatchObject({ status: "done", model: QWEN, reason: null });
    expect(sent()).toEqual([]);
  });

  it("no NVIDIA_API_KEY: runs on the fallback from the start, with the reason", async () => {
    const { calls } = fakeLlm();
    const next = (await runWithFallback(openEnv({ OPENROUTER_API_KEY: KEYS.OPENROUTER_API_KEY })))!;
    expect(calls.every((c) => c.url === OPENROUTER_URL)).toBe(true);
    expect(await run(job.runId)).toMatchObject({ status: "failed", reason: "skipped: no project key for nvidia" });
    expect(await run(next.runId)).toMatchObject({ status: "done", model: QWEN_OR, reason: `fallback from ${QWEN}: no project key for nvidia` });
  });

  it("no fallback configured: the run fails with the reason, as in M16", async () => {
    fakeLlm({ statusFor: (url) => (url === NVIDIA_URL ? 403 : undefined) });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await runWithFallback(openEnv(KEYS, ""));
    expect(sent()).toEqual([]);
    expect(await run(job.runId)).toMatchObject({ status: "failed", reason: "nvidia refused (403)" });

    await env.DB.prepare("DELETE FROM test_runs").run();
    await runWithFallback(openEnv({ OPENROUTER_API_KEY: "k" }, ""));
    expect(await run(job.runId)).toMatchObject({ status: "failed", reason: "skipped: no project key for nvidia" });
  });

  it("the fallback without its own key fails with both reasons; a fallback never falls back again", async () => {
    const { calls } = fakeLlm();
    const next = (await runWithFallback(openEnv({}, `${QWEN}=${QWEN_OR},${QWEN_OR}=${QWEN}`)))!;
    expect(calls).toHaveLength(0);
    expect(sent()).toHaveLength(1);
    expect(await run(next.runId)).toMatchObject({
      status: "failed",
      reason: `fallback from ${QWEN}: no project key for nvidia; skipped: no project key for openrouter`,
    });
  });

  it("a 5xx is not a refusal: no fallback, the queue retries on NVIDIA", async () => {
    fakeLlm({ statusFor: (url) => (url === NVIDIA_URL ? 503 : undefined) });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const msg = message(job);
    await handleTestJob(openEnv(KEYS), msg);
    expect(msg.retry).toHaveBeenCalled();
    expect(sent()).toEqual([]);
    expect(await run(job.runId)).toMatchObject({ status: "queued", model: QWEN });
  });

  it("neither key appears in logs or reasons", async () => {
    fakeLlm({ statusFor: () => 403 });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const next = (await runWithFallback(openEnv(KEYS)))!;
    const rows = [await run(job.runId), await run(next.runId)];
    expect(rows.map((r) => r!.status)).toEqual(["failed", "failed"]);
    expect(JSON.stringify([rows, log.mock.calls])).not.toMatch(/nvapi|sk-or|secret/);
  });
});

describe("free-tier label (CR-8)", () => {
  const base: Score = { model: "", kind: "text", with: 90, without: 40, tasks: 3, taskOrigin: "author", skillUse: null, tokensWith: 1200, tokensWithout: 800 };

  it("a free-tier model shows 'free tier' next to its token cost, on every surface", () => {
    const s = { ...base, model: "nvidia:qwen/qwen4-35b-a3b", freeTier: true as const };
    expect(scoreCells(s).tokens).toBe("1200 with / 800 without (free tier)");
    expect(scoreLine(s)).toContain("tokens 1200 with / 800 without (free tier))");
    expect(scoreCells({ ...s, tokensWith: null }).tokens).toBe("not measured (free tier)");
  });

  it("a paid model shows no label", () => {
    expect(scoreCells({ ...base, model: "openrouter:qwen/qwen4-35b-a3b" }).tokens).toBe("1200 with / 800 without");
  });
});

describe("curated import (CR-7)", () => {
  beforeEach(async () => {
    fakeAiAndVectorize();
    await env.DB.batch(["skill_scores", "test_runs", "skill_files", "skill_versions", "skills"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  });

  it("skills ingested from skills/imported/ are published unverified and not enqueued; contributor skills still are", async () => {
    const post = (id: string) =>
      exports.default.fetch("http://x/admin/ingest", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer test-token" },
        body: JSON.stringify({
          id,
          files: [{ path: "SKILL.md", contentBase64: b64(SKILL_MD) }],
          provenance: { onBehalfOf: "simonediroma", sources: [] },
        }),
      });
    expect((await post("imported/acme/fry-an-egg")).status).toBe(200);
    expect(env.TEST_JOBS.send).not.toHaveBeenCalled();
    expect(await env.DB.prepare("SELECT status FROM skills WHERE id = 'imported/acme/fry-an-egg'").first("status")).toBe("unverified");
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM test_runs").first("n")).toBe(0);

    expect((await post("cooking/fry-an-egg")).status).toBe(400); // identical content under another id
    await ingest({ "SKILL.md": SKILL_MD + "\nown words\n" });
    expect(env.TEST_JOBS.send).toHaveBeenCalledTimes(2);
  });
});
