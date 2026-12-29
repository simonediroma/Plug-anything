import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ingestSkill } from "../src/catalog/store";
import type { TestJob } from "../src/tests/consumer";
import { fakeAiAndVectorize } from "./fakes";

const md = (name: string) => `---\nname: ${name}\ndescription: Do ${name}.\nlicense: MIT\n---\n\n# ${name}\n`;
const retest = (body: unknown, token = "test-token") =>
  exports.default.fetch("http://x/admin/retest", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });

describe("POST /admin/retest (CR-5 one-off re-test)", () => {
  beforeEach(async () => {
    fakeAiAndVectorize();
    await env.DB.batch(["skill_scores", "test_runs", "skill_files", "skill_versions", "skills"].map((t) => env.DB.prepare(`DELETE FROM ${t}`)));
    for (const id of ["a/one", "b/two"]) {
      await ingestSkill(env, { id, files: [{ path: "SKILL.md", bytes: new TextEncoder().encode(md(id.split("/")[1]!)) }] }, { onBehalfOf: "o", sources: [] });
    }
    vi.mocked(env.TEST_JOBS.send).mockClear();
  });

  it("needs the ingest bearer token", async () => {
    const res = await retest({}, "wrong");
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: { code: "unauthorized", message: expect.any(String) } });
    expect(env.TEST_JOBS.send).not.toHaveBeenCalled();
  });

  it("enqueues a new text run per reference model for the current version of the named skills, even if already tested", async () => {
    const res = await retest({ ids: ["a/one", "nope/missing"] });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { enqueued: { id: string; runIds: string[] }[]; skipped: string[] };
    expect(body.enqueued.map((e) => e.id)).toEqual(["a/one"]);
    expect(body.enqueued[0]!.runIds).toHaveLength(2);
    expect(vi.mocked(env.TEST_JOBS.send).mock.calls.map((c) => (c[0] as TestJob).model)).toEqual(["anthropic:claude-haiku-5-5", "openai:gpt-5-mini"]);
    expect(body.skipped).toEqual(["nope/missing"]);
    const job = vi.mocked(env.TEST_JOBS.send).mock.calls[0]![0] as TestJob;
    expect(job).toMatchObject({ skillId: "a/one", keyMode: "project" });
    const runs = await env.DB.prepare("SELECT kind, status FROM test_runs WHERE skill_id = 'a/one'").all();
    expect(runs.results).toEqual([
      { kind: "text", status: "queued" },
      { kind: "text", status: "queued" },
    ]);
  });

  it("without ids: every skill", async () => {
    const res = await retest({});
    expect(((await res.json()) as { enqueued: unknown[] }).enqueued).toHaveLength(2);
  });

  it("models: only those reference models are enqueued (M17: a first suite measured on one model); others are refused", async () => {
    const res = await retest({ ids: ["a/one"], models: ["openai:gpt-5-mini"] });
    expect(res.status).toBe(200);
    expect(vi.mocked(env.TEST_JOBS.send).mock.calls.map((c) => (c[0] as TestJob).model)).toEqual(["openai:gpt-5-mini"]);
    const bad = await retest({ ids: ["a/one"], models: ["openrouter:qwen/qwen4-35b-a3b"] });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: { code: "invalid_request", message: "models must be a list of reference models" } });
    expect((await retest({ models: [] })).status).toBe(400);
  });

  it("rejects a malformed or oversized body", async () => {
    expect((await retest({ ids: "a/one" })).status).toBe(400);
    expect((await retest({ ids: ["x".repeat(70 * 1024)] })).status).toBe(413);
  });
});
