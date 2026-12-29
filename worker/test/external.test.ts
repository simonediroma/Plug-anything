import { env, exports } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enqueueExternal, handleExternalJob, type ExternalJob } from "../src/external/consumer";
import { config, externalSkills, isExternalSkill, rawUrl, type ExternalSkill } from "../src/external/list";
import { sha256Hex } from "../src/hub/ard/jcs";
import { spentThisMonth } from "../src/tests/budget";
import bundled from "../../config/external-skills.json";
import { fakeAiAndVectorize } from "./fakes";
import ardSchema from "./schemas/ard-entry.schema.json";
import { validate } from "./schemas/validate";

const MD = "---\nname: ad-copy\ndescription: Write <b>ads</b> | [x](javascript:1)\n---\n\n# Ads\nSee [guide](references/g.md).\n";
const GUIDE = "# Guide\nSECRET_SKILL_TEXT\n";
const HAIKU = "anthropic:claude-haiku-5-5";
const original = config.entries;
let entry: ExternalSkill;
let ip = 0;
const get = (path: string) => exports.default.fetch(`http://x${path}`, { headers: { "cf-connecting-ip": `10.6.0.${++ip}` } });
const admin = (body: unknown, token = "test-token") => exports.default.fetch("http://x/admin/external-test", { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
const runs = async () => (await env.DB.prepare("SELECT * FROM external_runs ORDER BY created_at").all<Record<string, unknown>>()).results;

// GitHub raw + Anthropic, by prompt kind.
function fakeNet(opts: { md?: string; llmStatus?: number; sourceStatus?: number; cutRuns?: boolean } = {}) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.startsWith("https://raw.githubusercontent.com/")) {
      if (opts.sourceStatus) return new Response("x", { status: opts.sourceStatus });
      return new Response(url.endsWith("SKILL.md") ? (opts.md ?? MD) : GUIDE);
    }
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    if (opts.llmStatus) return new Response('{"error":{"message":"provider detail"}}', { status: opts.llmStatus });
    const body = JSON.parse(String(init!.body)) as { system?: string; messages: { content: string }[] };
    const prompt = body.messages[0]!.content;
    const n = [1, 2, 3, 4, 5];
    const text = body.system?.includes("strict reviewer")
      ? JSON.stringify({ results: n.map(() => ({ verbatim: false, checkable: true })) })
      : prompt.includes("in the area below")
        ? JSON.stringify({ tasks: n.map((i) => ({ prompt: `Indep ${i}`, assertions: ["a", "b", "c"] })) })
        : body.system?.includes("follows an agent skill")
          ? JSON.stringify({ steps: [{ step: "s", followed: true }] })
          : body.system?.includes("grader")
            ? JSON.stringify({ results: ["a", "b", "c"].map(() => ({ passed: prompt.includes("OUTPUT_WITH") && !prompt.includes("OUTPUT_WITHOUT"), evidence: "e" })) })
            : body.system ? "OUTPUT_WITH" : "OUTPUT_WITHOUT";
    return Response.json({ content: [{ type: "text", text }], usage: { input_tokens: 100, output_tokens: 50 }, stop_reason: opts.cutRuns && text.startsWith("OUTPUT") ? "max_tokens" : "end_turn" });
  });
  return calls;
}

async function run(job: Partial<ExternalJob> = {}, attempts = 1) {
  const msg = { body: { runId: crypto.randomUUID(), externalId: entry.id, version: entry.version, model: HAIKU, ...job }, attempts, ack: vi.fn(), retry: vi.fn() };
  await handleExternalJob(env, msg);
  return { msg, row: (await env.DB.prepare("SELECT * FROM external_runs WHERE id = ?").bind(msg.body.runId).first<Record<string, unknown>>())! };
}

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM external_runs").run();
  await Promise.all((await env.CACHE.list()).keys.map((k) => env.CACHE.delete(k.name)));
  fakeAiAndVectorize();
  entry = {
    id: "octo/skills/ads/ad-copy", identifier: "urn:air:github.com:octo:skills:ad-copy", name: "ad-copy", description: "Write <b>ads</b> | [x](javascript:1)",
    repo: "octo/skills", commit: "c".repeat(40), dir: "ads/ad-copy", license: null, finder: "F", version: `sha256:${"1".repeat(64)}`,
    files: [{ path: "SKILL.md", sha256: await sha256Hex(MD), size: MD.length }, { path: "references/g.md", sha256: await sha256Hex(GUIDE), size: GUIDE.length }],
  };
  config.entries = [entry];
});
afterEach(() => {
  config.entries = original;
});

describe("external list", () => {
  it("every bundled entry is valid, unique and pinned", () => {
    expect((bundled as unknown[]).filter((e) => !isExternalSkill(e))).toEqual([]);
    const list = bundled as ExternalSkill[];
    for (const key of ["id", "identifier", "version"] as const) expect(new Set(list.map((e) => e[key])).size).toBe(list.length);
  });

  it("refuses entries that could make the Worker fetch elsewhere", () => {
    for (const bad of [{ repo: "a/b/../c" }, { commit: "main" }, { dir: "../x" }, { files: [{ ...entry.files[0], path: "../SKILL.md" }] }, { files: [] }]) expect(isExternalSkill({ ...entry, ...bad }), JSON.stringify(bad)).toBe(false);
    expect(rawUrl(entry, "references/g.md")).toBe(`https://raw.githubusercontent.com/octo/skills/${"c".repeat(40)}/ads/ad-copy/references/g.md`);
  });
});

describe("external runs", () => {
  it("measures the pinned content and publishes it, without storing its text", async () => {
    const calls = fakeNet();
    const { msg, row } = await run();
    expect(row).toMatchObject({ status: "done", score_with: 100, score_without: 0, model: HAIKU, task_origin: "generated-independent" });
    expect(row.cost_usd as number).toBeGreaterThan(0);
    expect(await spentThisMonth(env, new Date())).toBeCloseTo(row.cost_usd as number);
    expect(msg.ack).toHaveBeenCalledOnce();
    expect(JSON.stringify(row)).not.toContain("SECRET_SKILL_TEXT");
    // The key goes to the provider only.
    for (const c of calls.filter((c) => c.url.includes("githubusercontent"))) expect(JSON.stringify(c.init ?? {})).not.toContain("sk-test");

    const cat = await (await get("/evaluations/ai-catalog.json")).json<{ entries: { identifier: string; url: string; digest: string; trustManifests: { attestations: { uri: string; digest: string }[] }[] }[] }>();
    expect(validate(ardSchema as never, { $ref: "#/$defs/ArdManifest" }, cat)).toEqual([]);
    expect(cat.entries[0]).toMatchObject({ identifier: entry.identifier, url: rawUrl(entry, "SKILL.md") });
    const a = cat.entries[0]!.trustManifests[0]!.attestations[0]!;
    const doc = await (await get(new URL(a.uri).pathname)).text();
    expect(a.digest).toBe(`sha256:${await sha256Hex(doc)}`);
  });

  it("changed or missing source fails without spending or retrying", async () => {
    for (const opts of [{ md: MD.replace("Ads", "Bad") }, { sourceStatus: 404 }]) {
      const calls = fakeNet(opts);
      const { msg, row } = await run();
      expect(row).toMatchObject({ status: "failed", cost_usd: 0 });
      expect(msg.retry).not.toHaveBeenCalled();
      expect(calls.some((c) => c.url.includes("anthropic"))).toBe(false);
    }
  });

  it("records replies cut at the output cap next to the score", async () => {
    fakeNet({ cutRuns: true });
    expect((await run()).row).toMatchObject({ status: "done", reason: expect.stringMatching(/^\d+ replies cut at the 2000-token cap$/) });
  });

  it("retries a temporary failure, then gives up; never records provider text", async () => {
    fakeNet({ llmStatus: 503 });
    const first = await run();
    expect(first.row.status).toBe("queued");
    expect(first.msg.retry).toHaveBeenCalledOnce();
    const last = await run({}, 4);
    expect(last.row.status).toBe("failed");
    expect(JSON.stringify(last.row)).not.toContain("provider detail");
  });

  it("waits when the monthly cap is reached", async () => {
    await env.DB.prepare("INSERT INTO external_runs (id, external_id, version, model, status, cost_usd, created_at, finished_at) VALUES ('x', 'o', 'v', 'm', 'done', 9999, ?1, ?1)").bind(new Date().toISOString()).run();
    const calls = fakeNet();
    const { msg, row } = await run();
    expect(row.status).toBe("deferred_cap");
    expect(msg.ack).toHaveBeenCalledOnce();
    expect(env.TEST_JOBS.send).toHaveBeenCalledWith(expect.objectContaining({ externalId: entry.id }), { delaySeconds: expect.any(Number) });
    expect(calls.some((c) => c.url.includes("anthropic"))).toBe(false);
  });

  it("skips a version no longer listed", async () => {
    const { row } = await run({ version: "sha256:old" });
    expect(row).toMatchObject({ status: "failed", reason: expect.stringContaining("no longer listed") });
  });
});

describe("POST /admin/external-test", () => {
  it("needs the admin token, starts one run per model, and never twice", async () => {
    expect((await admin({}, "wrong")).status).toBe(401);
    expect((await admin({ ids: "x" })).status).toBe(400);
    const res = await (await admin({ ids: [entry.id, "nope"] })).json<{ enqueued: { runIds: string[] }[]; skipped: string[] }>();
    expect(res.enqueued[0]!.runIds).toHaveLength(2);
    expect(res.skipped).toEqual(["nope"]);
    expect(await runs()).toHaveLength(2);
    expect(await enqueueExternal(env, entry, false)).toEqual([]);
    expect(await enqueueExternal(env, entry, true)).toHaveLength(2);
  });
});

describe("/evaluations", () => {
  const seed = (model: string, w: number, wo: number) =>
    env.DB.prepare("INSERT INTO external_runs (id, external_id, version, model, status, score_with, score_without, task_count, task_origin, created_at, finished_at) VALUES (?1, ?2, ?3, ?4, 'done', ?5, ?6, 5, 'generated-independent', ?7, ?7)")
      .bind(crypto.randomUUID(), entry.id, entry.version, model, w, wo, new Date().toISOString()).run();

  it("shows losses too, escaped, on the page and its twin", async () => {
    config.entries = [{ ...entry, name: "<script>x</script>|y" }];
    await seed(HAIKU, 40, 70);
    const page = await (await get("/evaluations")).text();
    const md = await (await get("/evaluations.md")).text();
    for (const t of [page, md]) {
      expect(t).toContain("-30");
      expect(t).not.toContain("<script>x");
      expect(t).toContain(`https://github.com/octo/skills/tree/${"c".repeat(40)}/ads/ad-copy`);
    }
    expect(md).toContain("\\|y");
    for (const [, , row] of [md.split("\n").filter((l) => l.startsWith("| "))]) expect(row!.split(/(?<!\\)\|/)).toHaveLength(12);
  });

  it("lists an unmeasured skill as such, and keeps it out of the catalog", async () => {
    expect(await (await get("/evaluations")).text()).toContain("not measured yet");
    expect((await (await get("/evaluations/ai-catalog.json")).json<{ entries: unknown[] }>()).entries).toEqual([]);
    expect((await get(`/attestations/external/${"1".repeat(64)}.json`)).status).toBe(404);
  });

  it("is off on a company instance", () => {
    expect(externalSkills({ ...env, INSTANCE_MODE: "company" } as unknown as Env)).toEqual([]);
  });
});
