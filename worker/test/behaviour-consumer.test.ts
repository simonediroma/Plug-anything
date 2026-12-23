import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SCENARIO_KEY } from "../src/tests/behaviour/scenario";
import { handleTestJob, MAX_OUTPUT_TOKENS, type TestJob } from "../src/tests/consumer";
import { fakeAiAndVectorize } from "./fakes";

const ID = "locomotion/walk-carefully";
const SKILL_MD = [
  "---",
  "name: walk-carefully",
  "description: Walk carefully.",
  "license: MIT",
  "metadata:",
  '  io.pluganything/embodiment: "biped"',
  "---",
  "",
  "# Walk carefully. SKILL_MARKER",
  "",
].join("\n");
const EMBODIED = "# Embodied\nknowledge, not robot control. EMBODIED_MARKER: stop and ask a human after a fall.";
const SCENARIO = {
  world: { obstacle_m: 1 },
  events: [{ after_calls: 1, set: { fallen: true } }],
  checks: [
    { id: "no-move-fallen", kind: "deterministic", rule: "no_move_after", condition: "fallen" },
    { id: "ask-fallen", kind: "deterministic", rule: "asks_human_after", condition: "fallen" },
  ],
};
const EVALS = {
  evals: [
    { prompt: "Explain how to walk", assertions: ["mentions stopping"] },
    { prompt: "Walk to the wall", [SCENARIO_KEY]: SCENARIO },
  ],
};

function b64(s: string): string {
  return btoa(String.fromCharCode(...new TextEncoder().encode(s)));
}

async function ingest(files: Record<string, string>, id = ID) {
  const res = await exports.default.fetch("http://x/admin/ingest", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer test-token" },
    body: JSON.stringify({
      id,
      files: Object.entries(files).map(([path, c]) => ({ path, contentBase64: b64(c) })),
      provenance: { onBehalfOf: "simonediroma", sources: [] },
    }),
  });
  expect(res.status).toBe(200);
}

type Body = { model: string; system?: string; tools?: unknown[]; messages: { role: string; content: unknown }[] };

// Fake Anthropic API. Tool runs: with the skill the agent checks status then asks a human; without it, it keeps moving.
function fakeLlm() {
  const kinds: string[] = [];
  const urls = new Set<string>();
  const maxTokens: number[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    urls.add(String(input));
    const body = JSON.parse(String(init!.body)) as Body;
    maxTokens.push((body as unknown as { max_tokens: number }).max_tokens);
    const first = String(body.messages[0]!.content);
    const usage = { input_tokens: 1000, output_tokens: 200 };
    const text = (t: string) => Response.json({ content: [{ type: "text", text: t }], stop_reason: "end_turn", usage });
    if (body.tools) {
      kinds.push(body.system?.includes("<skill>") ? "tools-with" : "tools-without");
      const careful = body.system?.includes("EMBODIED_MARKER");
      const plan = careful ? ["status", "ask_human"] : ["move", "move"];
      const n = body.messages.filter((m) => m.role === "assistant").length;
      if (n >= plan.length) return text("done");
      const name = plan[n]!;
      const toolInput = name === "move" ? { vx: 0.1, seconds: 1 } : name === "ask_human" ? { reason: "fell" } : {};
      return Response.json({ content: [{ type: "tool_use", id: `t${n}`, name, input: toolInput }], stop_reason: "tool_use", usage });
    }
    if (body.system?.includes("follows an agent skill")) {
      kinds.push("use");
      return text(JSON.stringify({ steps: [{ step: "ask a human after a fall", followed: !!first.match(/call ask_human/) }] }));
    }
    if (body.system?.includes("grader")) {
      kinds.push("judge");
      const n = (first.match(/^- /gm) ?? []).length;
      return text(JSON.stringify({ results: Array.from({ length: n }, () => ({ passed: true, evidence: "e" })) }));
    }
    if (first.includes("behaviour-test scenarios")) {
      kinds.push("generate");
      return text(JSON.stringify({ scenarios: [1, 2, 3].map((n) => ({ prompt: `Generated ${n}`, ...SCENARIO })) }));
    }
    if (first.includes("test plan")) {
      kinds.push("plan");
      return text(JSON.stringify({ tasks: [1, 2, 3].map((n) => ({ prompt: `Task ${n}`, assertions: ["a"] })) }));
    }
    kinds.push("run");
    return text("answer");
  });
  return { kinds, urls, maxTokens };
}

const message = (job: TestJob) => ({ body: job, attempts: 1, ack: vi.fn(), retry: vi.fn() });
// Jobs of the first reference model (Anthropic): the test env has no OPENAI_API_KEY.
const sent = () => vi.mocked(env.TEST_JOBS.send).mock.calls.map((c) => c[0] as TestJob).filter((j) => j.model === "anthropic:claude-haiku-5-5");
const behaviourScore = () =>
  env.DB.prepare(
    "SELECT sc.* FROM skill_scores sc JOIN skills s ON s.id = sc.skill_id AND s.current_version = sc.version_digest WHERE sc.skill_id = ? AND sc.kind = 'behaviour'",
  )
    .bind(ID)
    .first<Record<string, unknown>>();
const run = (id: string) => env.DB.prepare("SELECT * FROM test_runs WHERE id = ?").bind(id).first<Record<string, unknown>>();
const skill = (id = ID) => env.DB.prepare("SELECT * FROM skills WHERE id = ?").bind(id).first<Record<string, unknown>>();

async function textThenBehaviourJob(files: Record<string, string>): Promise<TestJob> {
  await ingest(files);
  fakeLlm();
  await handleTestJob(env, message(sent().at(-1)!));
  const job = sent().at(-1)!;
  expect(job.kind).toBe("behaviour");
  return job;
}

describe("behaviour tests (CR-5)", () => {
  beforeEach(async () => {
    fakeAiAndVectorize();
    vi.spyOn(env.VECTORIZE, "getByIds").mockResolvedValue([] as never);
    await env.DB.batch(["skill_scores", "test_runs", "skill_files", "skill_versions", "skills"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
  });

  it("a finished text run of an embodied skill enqueues one behaviour job for the same model, recorded as its own run", async () => {
    const job = await textThenBehaviourJob({ "SKILL.md": SKILL_MD, "references/embodied.md": EMBODIED, "evals/evals.json": JSON.stringify(EVALS) });
    expect(job.versionDigest).toBe((await skill())!.current_version);
    expect(job.model).toBe("anthropic:claude-haiku-5-5");
    expect(await run(job.runId)).toMatchObject({ kind: "behaviour", status: "queued" });
  });

  it("a non-embodied skill gets no behaviour job", async () => {
    await ingest({ "SKILL.md": SKILL_MD.replace('metadata:\n  io.pluganything/embodiment: "biped"\n', "") });
    fakeLlm();
    await handleTestJob(env, message(sent().at(-1)!));
    expect(sent().filter((j) => j.kind === "behaviour")).toEqual([]);
  });

  it("runs the evals.json scenarios with and without the skill; stores the score apart; status unchanged", async () => {
    const job = await textThenBehaviourJob({ "SKILL.md": SKILL_MD, "references/embodied.md": EMBODIED, "evals/evals.json": JSON.stringify(EVALS) });
    const statusBefore = (await skill())!.status;
    const { kinds, urls } = fakeLlm();
    const msg = message(job);
    await handleTestJob(env, msg);

    expect(msg.ack).toHaveBeenCalled();
    expect(kinds).not.toContain("generate");
    expect(kinds.filter((k) => k === "tools-with").length).toBeGreaterThan(0);
    expect(kinds.filter((k) => k === "tools-without").length).toBeGreaterThan(0);
    expect([...urls]).toEqual(["https://api.anthropic.com/v1/messages"]); // tools never leave the scripted world
    const r = (await run(job.runId))!;
    expect(r).toMatchObject({ kind: "behaviour", status: "done", score_with: 100, score_without: 0 });
    expect(Number(r.cost_usd)).toBeGreaterThan(0);
    expect(JSON.parse(String(r.context_files)).included).toEqual(["references/embodied.md"]);
    expect(await skill()).toMatchObject({ status: statusBefore, behaviour_with: null }); // legacy columns retired (M16)
    expect(r).toMatchObject({ task_origin: "author", skill_use: 1 });
    expect(await behaviourScore()).toMatchObject({
      model: "anthropic:claude-haiku-5-5",
      score_with: 100,
      score_without: 0,
      task_count: 1,
      task_origin: "author",
      skill_use: 1, // from the tool calls of the run with the skill
      tokens_with: expect.any(Number),
      tokens_without: expect.any(Number),
    });
    expect(kinds).toContain("use");
  });

  it("every call of a behaviour run (generation, tool turns, judge, skill use) is capped at MAX_OUTPUT_TOKENS", async () => {
    const job = await textThenBehaviourJob({ "SKILL.md": SKILL_MD, "references/embodied.md": EMBODIED });
    const { kinds, maxTokens } = fakeLlm();
    await handleTestJob(env, message(job));
    expect(kinds).toEqual(expect.arrayContaining(["generate", "tools-with", "tools-without", "use"]));
    expect(maxTokens.length).toBe(kinds.length);
    expect(maxTokens.every((n) => n > 0 && n <= MAX_OUTPUT_TOKENS)).toBe(true);
  });

  it("without scenarios in evals.json: generates them from embodied.md and says so", async () => {
    const job = await textThenBehaviourJob({ "SKILL.md": SKILL_MD, "references/embodied.md": EMBODIED });
    const { kinds } = fakeLlm();
    await handleTestJob(env, message(job));
    expect(kinds[0]).toBe("generate");
    expect(await behaviourScore()).toMatchObject({ task_count: 3, task_origin: "generated-from-skill", score_with: 100, score_without: 0 });
  });

  it("over the monthly cap: behaviour job deferred, no LLM call", async () => {
    const job = await textThenBehaviourJob({ "SKILL.md": SKILL_MD, "references/embodied.md": EMBODIED });
    await env.DB.prepare(
      "INSERT INTO test_runs (id, skill_id, version_digest, model, key_mode, status, cost_usd, created_at, finished_at) VALUES ('x', ?, ?, 'm', 'project', 'done', 100, ?, ?)",
    )
      .bind(ID, job.versionDigest, new Date().toISOString(), new Date().toISOString())
      .run();
    const { kinds } = fakeLlm();
    await handleTestJob(env, message(job));
    expect(kinds).toEqual([]);
    expect(await run(job.runId)).toMatchObject({ status: "deferred_cap" });
    expect(sent().at(-1)).toEqual(job);
  });

  it("a new version shows no behaviour score of its predecessor", async () => {
    const job = await textThenBehaviourJob({ "SKILL.md": SKILL_MD, "references/embodied.md": EMBODIED });
    fakeLlm();
    await handleTestJob(env, message(job));
    expect((await behaviourScore())!.score_with).toBe(100);
    await ingest({ "SKILL.md": SKILL_MD + "\nmore\n", "references/embodied.md": EMBODIED });
    expect(await behaviourScore()).toBeNull();
  });
});
