import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { ingestSkill } from "../src/catalog/store";
import { fakeAiAndVectorize } from "./fakes";

type RpcResponse<T = Record<string, unknown>> = { result?: T; error?: { code: number; message: string } };
type Entry = { uri: string; frontmatter: Record<string, unknown>; resources: { uri: string; digest: string; size: number }[]; _meta?: Record<string, unknown> };

const ID = "cooking/fry-an-egg";
const ORIGIN = `http://localhost:8787/s/${ID}/mcp`;
const FILES: Record<string, string | Uint8Array> = {
  "SKILL.md": "---\nname: fry-an-egg\ndescription: Fry an egg.\nlicense: MIT\n---\n\n# Fry\nSee [guide](references/GUIDE.md).\n",
  "references/GUIDE.md": "# Guide\nMedium heat.\n",
  "assets/pan.png": new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 255]),
};

let fakes: ReturnType<typeof fakeAiAndVectorize>;
let ipCounter = 0;

async function ingest(id = ID, files = FILES) {
  const enc = (v: string | Uint8Array) => (typeof v === "string" ? new TextEncoder().encode(v) : v);
  await ingestSkill(env, { id, files: Object.entries(files).map(([path, v]) => ({ path, bytes: enc(v) })) }, { onBehalfOf: "simonediroma", sources: [] });
}

function skillMd(name: string): string {
  return `---\nname: ${name}\ndescription: Do ${name}.\nlicense: MIT\n---\n\n# ${name}\n`;
}

async function rpc<T>(path: string, method: string, params: unknown = {}): Promise<RpcResponse<T>> {
  const res = await exports.default.fetch(`http://x${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "cf-connecting-ip": `10.2.0.${++ipCounter}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  expect(res.status).toBe(200);
  const text = await res.text();
  const data = text.split("\n").find((l) => l.startsWith("data: "));
  return JSON.parse(data ? data.slice("data: ".length) : text) as RpcResponse<T>;
}

const hub = <T>(method: string, params?: unknown) => rpc<T>("/mcp", method, params);
const dedicated = <T>(method: string, params?: unknown) => rpc<T>(`/s/${ID}/mcp`, method, params);

function withoutMeta(e: Entry): Entry {
  const { _meta, ...rest } = e;
  return rest;
}

beforeEach(async () => {
  await env.DB.batch([env.DB.prepare("DELETE FROM skill_scores"), env.DB.prepare("DELETE FROM test_runs"), env.DB.prepare("DELETE FROM skill_files"), env.DB.prepare("DELETE FROM skill_versions"), env.DB.prepare("DELETE FROM skills")]);
  const listed = await env.SKILL_FILES.list();
  await Promise.all(listed.objects.map((o) => env.SKILL_FILES.delete(o.key)));
  fakes = fakeAiAndVectorize();
});

describe("hub initialize", () => {
  it("declares the SEP-2640 extension and tools, with instructions on untrusted content and host approval", async () => {
    const { result } = await hub<{ capabilities: { extensions?: Record<string, unknown>; tools?: unknown }; instructions?: string }>("initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "test", version: "0" },
    });
    expect(result!.capabilities.extensions).toHaveProperty(["io.modelcontextprotocol/skills"]);
    expect(result!.capabilities.tools).toBeDefined();
    expect(result!.instructions).toMatch(/untrusted/i);
    expect(result!.instructions).toMatch(/approv/i);
  });

  it("still lists search and fetch", async () => {
    const { result } = await hub<{ tools: { name: string }[] }>("tools/list");
    expect(result!.tools.map((t) => t.name)).toEqual(["search", "fetch"]);
  });
});

describe("hub skills/get and resources/read", () => {
  it("skills/get returns the same entry (uri, frontmatter, digests) as the dedicated server, plus its origin", async () => {
    await ingest();
    const uri = `skill://${ID}/SKILL.md`;
    const own = await dedicated<{ skill: Entry }>("skills/get", { uri });
    const proxied = await hub<{ skill: Entry }>("skills/get", { uri });
    expect(withoutMeta(proxied.result!.skill)).toEqual(own.result!.skill);
    expect(proxied.result!.skill._meta).toEqual({ "io.pluganything/origin": { serverUrl: ORIGIN } });
  });

  it("resources/read returns the same bytes as the dedicated server (text and blob)", async () => {
    await ingest();
    for (const path of ["SKILL.md", "references/GUIDE.md", "assets/pan.png"]) {
      const params = { uri: `skill://${ID}/${path}` };
      const own = await dedicated("resources/read", params);
      const proxied = await hub("resources/read", params);
      expect(proxied.result).toEqual(own.result);
    }
  });

  it("unknown skill or file → -32602", async () => {
    await ingest();
    expect((await hub("skills/get", { uri: "skill://nope/SKILL.md" })).error!.code).toBe(-32602);
    expect((await hub("resources/read", { uri: `skill://${ID}/references/NOPE.md` })).error!.code).toBe(-32602);
    expect((await hub("resources/read", { uri: "skill://../../etc/passwd" })).error!.code).toBe(-32602);
  });

  it("resolves the longest ingested id when ids nest", async () => {
    await ingest("cooking", { "SKILL.md": skillMd("cooking") });
    await ingest();
    const { result } = await hub<{ contents: { text: string }[] }>("resources/read", { uri: `skill://${ID}/references/GUIDE.md` });
    expect(result!.contents[0]!.text).toBe("# Guide\nMedium heat.\n");
  });
});

describe("hub skills/list", () => {
  it("is paginated: pages of 20 by id, with a cursor, never the full catalog", async () => {
    for (let i = 0; i < 25; i++) await ingest(`many/s-${String(i).padStart(2, "0")}`, { "SKILL.md": skillMd(`s-${String(i).padStart(2, "0")}`) });
    const first = await hub<{ skills: Entry[]; nextCursor?: string }>("skills/list");
    expect(first.result!.skills).toHaveLength(20);
    expect(first.result!.skills[0]!.uri).toBe("skill://many/s-00/SKILL.md");
    expect(first.result!.skills[0]!._meta).toEqual({ "io.pluganything/origin": { serverUrl: "http://localhost:8787/s/many/s-00/mcp" } });
    expect(first.result!.nextCursor).toBeTypeOf("string");
    const second = await hub<{ skills: Entry[]; nextCursor?: string }>("skills/list", { cursor: first.result!.nextCursor });
    expect(second.result!.skills.map((s) => s.uri)).toEqual([20, 21, 22, 23, 24].map((i) => `skill://many/s-${i}/SKILL.md`));
    expect(second.result!.nextCursor).toBeUndefined();
  });

  it("invalid cursor → -32602", async () => {
    expect((await hub("skills/list", { cursor: "'; DROP TABLE skills" })).error!.code).toBe(-32602);
  });
});

describe("install link in search and fetch", () => {
  type CallResult = { content: { text: string }[] };

  it("search results carry installUrl and a one-line install hint", async () => {
    await ingest();
    fakes.query.mockResolvedValue({ matches: [{ id: ID, score: 0.9 }], count: 1 } as never);
    const { result } = await hub<CallResult>("tools/call", { name: "search", arguments: { query: "egg" } });
    const [hit] = (JSON.parse(result!.content[0]!.text) as { results: { installUrl: string; installHint: string }[] }).results;
    expect(hit!.installUrl).toBe(ORIGIN);
    expect(hit!.installHint).toContain(ORIGIN);
    expect(hit!.installHint).not.toContain("\n");
  });

  it("fetch result carries installUrl and a one-line install hint", async () => {
    await ingest();
    const { result } = await hub<CallResult>("tools/call", { name: "fetch", arguments: { id: ID } });
    const doc = JSON.parse(result!.content[0]!.text) as { installUrl: string; installHint: string };
    expect(doc.installUrl).toBe(ORIGIN);
    expect(doc.installHint).toContain(ORIGIN);
    expect(doc.installHint).not.toContain("\n");
  });
});
