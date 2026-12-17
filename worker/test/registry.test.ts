import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { parse } from "yaml";
import { ingestSkill } from "../src/catalog/store";
import { fakeAiAndVectorize } from "./fakes";
import openapiText from "./schemas/registry-openapi.yaml?raw";
import serverSchema from "./schemas/server.schema.json";
import { validate } from "./schemas/validate";

type Schema = Record<string, unknown>;
type ServerDetail = { $schema: string; name: string; description: string; version: string; remotes: { type: string; url: string }[] };
type ServerList = { servers: { server: ServerDetail }[]; metadata: { nextCursor?: string; count: number } };

const APP_URL = env.APP_URL;
const openapi = parse(openapiText) as Schema;
const component = (name: string) => ({ $ref: `#/components/schemas/${name}` });

const md = (name: string, description = `Do ${name}. Use when asked to ${name}.`) => `---\nname: ${name}\ndescription: ${description}\nlicense: MIT\n---\n\n# ${name}\nSee [guide](references/GUIDE.md).\n`;

let ipCounter = 0;

async function ingest(id: string, skillMd = md(id.split("/").pop()!)) {
  const files = { "SKILL.md": skillMd, "references/GUIDE.md": `# Guide for ${id}\n` };
  const enc = new TextEncoder();
  await ingestSkill(env, { id, files: Object.entries(files).map(([path, v]) => ({ path, bytes: enc.encode(v) })) }, { onBehalfOf: "simonediroma", sources: [] });
}

function get(path: string, ip = `10.9.0.${++ipCounter}`, method = "GET"): Promise<Response> {
  return exports.default.fetch(`http://x${path}`, { method, headers: { "cf-connecting-ip": ip } });
}

async function json<T>(path: string): Promise<T> {
  const res = await get(path);
  expect(res.status, path).toBe(200);
  expect(res.headers.get("content-type")).toContain("application/json");
  return res.json<T>();
}

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const enc = (name: string) => encodeURIComponent(`io.github.simonediroma/${name}`);

beforeEach(async () => {
  await env.DB.batch([env.DB.prepare("DELETE FROM skill_files"), env.DB.prepare("DELETE FROM skill_versions"), env.DB.prepare("DELETE FROM skills")]);
  const listed = await env.CACHE.list();
  await Promise.all(listed.keys.map((k) => env.CACHE.delete(k.name)));
  fakeAiAndVectorize();
});

describe("GET /s/<id>/server.json", () => {
  it("validates against the official server.json schema", async () => {
    await ingest("cooking/fry-an-egg");
    const body = await json<ServerDetail>("/s/cooking/fry-an-egg/server.json");
    expect(validate(serverSchema as Schema, serverSchema as Schema, body)).toEqual([]);
    expect(body.$schema).toBe("https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json");
    expect(body.name).toBe("io.github.simonediroma/fry-an-egg");
    expect(body.remotes).toEqual([{ type: "streamable-http", url: `${APP_URL}/s/cooking/fry-an-egg/mcp` }]);
  });

  it("changes version when the skill's content changes", async () => {
    await ingest("cooking/fry-an-egg");
    const v1 = (await json<ServerDetail>("/s/cooking/fry-an-egg/server.json")).version;
    await ingest("cooking/fry-an-egg", md("fry-an-egg", "Fry an egg, sunny side up."));
    const v2 = (await json<ServerDetail>("/s/cooking/fry-an-egg/server.json")).version;
    expect(v1).not.toBe(v2);
  });

  it("truncates a long description to the schema's 100 characters", async () => {
    await ingest("cooking/fry-an-egg", md("fry-an-egg", "x".repeat(300)));
    const body = await json<ServerDetail>("/s/cooking/fry-an-egg/server.json");
    expect([...body.description]).toHaveLength(100);
    expect(validate(serverSchema as Schema, serverSchema as Schema, body)).toEqual([]);
  });

  it("answers 404 for an unknown skill", async () => {
    const res = await get("/s/cooking/nope/server.json");
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ error: { code: "not_found" } });
  });
});

describe("MCP Registry API", () => {
  it("lists servers as a ServerList with cursor pagination", async () => {
    for (const id of ["a/alpha", "b/bravo", "c/charlie"]) await ingest(id);
    const page1 = await json<ServerList>("/v0/servers?limit=2");
    expect(validate(openapi, component("ServerList"), page1)).toEqual([]);
    expect(page1.servers.map((s) => s.server.name)).toEqual(["io.github.simonediroma/alpha", "io.github.simonediroma/bravo"]);
    expect(page1.metadata.count).toBe(2);
    const page2 = await json<ServerList>(`/v0/servers?limit=2&cursor=${encodeURIComponent(page1.metadata.nextCursor!)}`);
    expect(page2.servers.map((s) => s.server.name)).toEqual(["io.github.simonediroma/charlie"]);
    expect(page2.metadata.nextCursor).toBeUndefined();
  });

  it("serves the same list under /v0.1 and filters by search", async () => {
    for (const id of ["a/alpha", "b/bravo"]) await ingest(id);
    const list = await json<ServerList>("/v0.1/servers?search=brav");
    expect(list.servers.map((s) => s.server.name)).toEqual(["io.github.simonediroma/bravo"]);
    const v = list.servers[0]!.server.version;
    const byVersion = await json<ServerList>(`/v0/servers?version=${encodeURIComponent(v)}`);
    expect(byVersion.servers.map((s) => s.server.version)).toEqual([v]);
    expect((await json<ServerList>("/v0/servers?version=latest")).servers).toHaveLength(2);
  });

  it("rejects a bad limit or cursor with 400", async () => {
    for (const q of ["limit=0", "limit=101", "limit=abc", "limit=1.5", "cursor=..%2Fx", `cursor=${"a".repeat(300)}`]) {
      const res = await get(`/v0/servers?${q}`);
      expect(res.status, q).toBe(400);
      expect(await res.json()).toMatchObject({ error: { code: "invalid_request" } });
    }
  });

  it("gets one server by URL-encoded name, and its versions", async () => {
    await ingest("cooking/fry-an-egg");
    const one = await json<{ server: ServerDetail }>(`/v0/servers/${enc("fry-an-egg")}`);
    expect(validate(openapi, component("ServerResponse"), one)).toEqual([]);
    expect(one.server.name).toBe("io.github.simonediroma/fry-an-egg");

    const versions = await json<ServerList>(`/v0.1/servers/${enc("fry-an-egg")}/versions`);
    expect(validate(openapi, component("ServerList"), versions)).toEqual([]);
    expect(versions.servers).toEqual([one]);
    for (const v of ["latest", encodeURIComponent(one.server.version)]) {
      expect(await json(`/v0.1/servers/${enc("fry-an-egg")}/versions/${v}`)).toEqual(one);
    }
    expect((await get(`/v0.1/servers/${enc("fry-an-egg")}/versions/9.9.9`)).status).toBe(404);
  });

  it("answers 404 for an unknown server name", async () => {
    for (const name of [enc("nope"), encodeURIComponent("io.github.other/fry-an-egg"), "not-a-name"]) {
      expect((await get(`/v0/servers/${name}`)).status, name).toBe(404);
    }
  });
});

describe("GET /.well-known/agent-skills/index.json", () => {
  it("follows the Agent Skills Discovery RFC v0.2.0 with the stored SKILL.md digest", async () => {
    await ingest("cooking/fry-an-egg");
    const res = await get("/.well-known/agent-skills/index.json");
    expect(res.headers.get("content-type")).toContain("application/json");
    const index = await res.json<{ $schema: string; skills: Record<string, string>[] }>();
    expect(index.$schema).toBe("https://schemas.agentskills.io/discovery/0.2.0/schema.json");
    const stored = await env.DB.prepare(
      "SELECT f.sha256 FROM skills s JOIN skill_versions v ON v.digest = s.current_version JOIN skill_files f ON f.version_digest = v.digest AND f.path = 'SKILL.md'",
    ).first<string>("sha256");
    expect(index.skills).toEqual([
      {
        name: "fry-an-egg",
        type: "skill-md",
        description: "Do fry-an-egg. Use when asked to fry-an-egg.",
        url: "/.well-known/agent-skills/fry-an-egg/SKILL.md",
        digest: `sha256:${stored}`,
      },
    ]);

    // The artifact at `url` verifies against `digest`, and its relative links resolve.
    const file = await get(index.skills[0]!.url!);
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toContain("text/markdown");
    expect(file.headers.get("x-content-type-options")).toBe("nosniff");
    expect(`sha256:${await sha256Hex(await file.arrayBuffer())}`).toBe(index.skills[0]!.digest);
    const guide = await get("/.well-known/agent-skills/fry-an-egg/references/GUIDE.md");
    expect(await guide.text()).toBe("# Guide for cooking/fry-an-egg\n");
  });

  it("supports HEAD and answers 404 for unknown skills or files", async () => {
    await ingest("cooking/fry-an-egg");
    expect((await get("/.well-known/agent-skills/index.json", undefined, "HEAD")).status).toBe(200);
    expect((await get("/.well-known/agent-skills/nope/SKILL.md")).status).toBe(404);
    expect((await get("/.well-known/agent-skills/fry-an-egg/references/NOPE.md")).status).toBe(404);
  });

  it("lists a name shared by two skills once, owned by the first id", async () => {
    await ingest("a/fry-an-egg");
    await ingest("b/fry-an-egg", md("fry-an-egg", "Another egg."));
    const index = await json<{ skills: { name: string; description: string }[] }>("/.well-known/agent-skills/index.json");
    expect(index.skills).toEqual([expect.objectContaining({ name: "fry-an-egg", description: "Do fry-an-egg. Use when asked to fry-an-egg." })]);
    const list = await json<ServerList>("/v0/servers");
    expect(list.servers).toHaveLength(1);
  });
});

describe("KV cache", () => {
  const paths = ["/s/a/alpha/server.json", "/v0/servers", `/v0/servers/${enc("alpha")}`, "/.well-known/agent-skills/index.json"];

  it("serves cached bodies until ingestSkill invalidates them", async () => {
    await ingest("a/alpha");
    const before = await Promise.all(paths.map((p) => get(p).then((r) => r.text())));
    // A change that bypasses ingest is not seen: the responses come from KV.
    await env.DB.prepare("UPDATE skills SET description = 'changed behind the cache'").run();
    for (const [i, p] of paths.entries()) expect(await (await get(p)).text(), p).toBe(before[i]);

    await ingest("b/bravo");
    for (const p of paths) expect(await (await get(p)).text(), p).toContain("changed behind the cache");
  });
});

describe("rate limit", () => {
  it("answers 429 after 60 uncached requests a minute from one IP", async () => {
    // One fixed rate-limit window: requests straddling a minute boundary would reset the count.
    const now = vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
    onTestFinished(() => now.mockRestore());
    const statuses: number[] = [];
    for (let i = 0; i < 61; i++) statuses.push((await get("/s/x/nope/server.json", "10.99.0.1")).status);
    expect(statuses.slice(0, 60).every((s) => s === 404)).toBe(true);
    expect(statuses[60]).toBe(429);
  });
});
