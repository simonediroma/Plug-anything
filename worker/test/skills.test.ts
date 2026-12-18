import { env, exports } from "cloudflare:workers";
import { skillEntry } from "@modelcontextprotocol/server/ext/skills";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { ingestSkill } from "../src/catalog/store";
import { fakeAiAndVectorize } from "./fakes";

type RpcResponse<T = Record<string, unknown>> = { result?: T; error?: { code: number; message: string } };
type Entry = { uri: string; frontmatter: Record<string, unknown>; resources: { uri: string; digest: string; size: number }[] };

const ID = "cooking/fry-an-egg";
const SKILL_MD = "---\nname: fry-an-egg\ndescription: Fry an egg. Use when asked to fry an egg.\nlicense: MIT\nmetadata:\n  author: someone\n---\n\n# Fry\nSee [guide](references/GUIDE.md).\n";
const FILES: Record<string, string | Uint8Array> = {
  "SKILL.md": SKILL_MD,
  "references/GUIDE.md": "# Guide\nMedium heat.\n",
  "assets/pan.png": new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 255]),
};

let ipCounter = 0;

async function guideSha(): Promise<string> {
  const { resources } = await skillEntry(ID, FILES);
  return (resources as Entry["resources"]).find((r) => r.uri.endsWith("GUIDE.md"))!.digest.slice("sha256:".length);
}

function bytes(v: string | Uint8Array): Uint8Array {
  return typeof v === "string" ? new TextEncoder().encode(v) : v;
}

async function ingest(id = ID, files = FILES) {
  await ingestSkill(env, { id, files: Object.entries(files).map(([path, v]) => ({ path, bytes: bytes(v) })) }, { onBehalfOf: "simonediroma", sources: [] });
}

function post(path: string, body: unknown, ip = `10.1.0.${++ipCounter}`): Promise<Response> {
  return exports.default.fetch(`http://x${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "cf-connecting-ip": ip },
    body: JSON.stringify(body),
  });
}

// Stateless 2025-era requests are answered over SSE: one `data:` line carries the JSON-RPC response.
async function rpcBody<T>(res: Response): Promise<T> {
  const text = await res.text();
  const data = text.split("\n").find((l) => l.startsWith("data: "));
  return JSON.parse(data ? data.slice("data: ".length) : text) as T;
}

async function rpc<T>(method: string, params: unknown = {}, id = ID): Promise<RpcResponse<T>> {
  const res = await post(`/s/${id}/mcp`, { jsonrpc: "2.0", id: 1, method, params });
  expect(res.status).toBe(200);
  return rpcBody<RpcResponse<T>>(res);
}

beforeEach(async () => {
  await env.DB.batch([env.DB.prepare("DELETE FROM skill_files"), env.DB.prepare("DELETE FROM skill_versions"), env.DB.prepare("DELETE FROM skills")]);
  const listed = await env.SKILL_FILES.list();
  await Promise.all(listed.objects.map((o) => env.SKILL_FILES.delete(o.key)));
  fakeAiAndVectorize();
});

describe("/s/<id>/mcp", () => {
  it("initialize declares the SEP-2640 extension", async () => {
    await ingest();
    const { result } = await rpc<{ capabilities: { extensions?: Record<string, unknown> } }>("initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "test", version: "0" },
    });
    expect(result!.capabilities.extensions).toHaveProperty(["io.modelcontextprotocol/skills"]);
  });

  it("skills/list and skills/get return the stored manifest, equal to what the SDK computes", async () => {
    await ingest();
    const expected = await skillEntry(ID, FILES);
    const manifest = JSON.parse(
      (await env.DB.prepare("SELECT v.manifest FROM skills s JOIN skill_versions v ON v.digest = s.current_version WHERE s.id = ?").bind(ID).first<string>("manifest"))!,
    ) as { files: { path: string; digest: string; size: number }[] };

    const list = await rpc<{ skills: Entry[] }>("skills/list");
    expect(list.result!.skills).toEqual([expected]);
    const [entry] = list.result!.skills;
    expect(entry!.uri).toBe(`skill://${ID}/SKILL.md`);
    expect(entry!.frontmatter).toEqual({ name: "fry-an-egg", description: "Fry an egg. Use when asked to fry an egg.", license: "MIT", metadata: { author: "someone" } });
    expect(entry!.resources).toEqual(manifest.files.map((f) => ({ uri: `skill://${ID}/${f.path}`, digest: f.digest, size: f.size })));

    const get = await rpc<{ skill: Entry }>("skills/get", { uri: `skill://${ID}/SKILL.md` });
    expect(get.result!.skill).toEqual(expected);
  });

  it("skills/get of another uri is -32602", async () => {
    await ingest();
    const { error } = await rpc("skills/get", { uri: "skill://other/thing/SKILL.md" });
    expect(error!.code).toBe(-32602);
  });

  it("serves the current version after a re-ingest", async () => {
    await ingest();
    const v2 = { ...FILES, "references/GUIDE.md": "# Guide\nLow heat.\n" };
    await ingest(ID, v2);
    const list = await rpc<{ skills: Entry[] }>("skills/list");
    expect(list.result!.skills).toEqual([await skillEntry(ID, v2)]);
    const read = await rpc<{ contents: { text: string }[] }>("resources/read", { uri: `skill://${ID}/references/GUIDE.md` });
    expect(read.result!.contents[0]!.text).toBe("# Guide\nLow heat.\n");
  });
});

describe("resources/list", () => {
  it("lists SKILL.md with the frontmatter name and description (SEP-2640 SHOULD)", async () => {
    await ingest();
    const res = await rpc<{ resources: { uri: string; name: string; description?: string; mimeType?: string; size?: number }[] }>("resources/list");
    expect(res.result?.resources).toEqual([
      {
        uri: `skill://${ID}/SKILL.md`,
        name: "fry-an-egg",
        description: "Fry an egg. Use when asked to fry an egg.",
        mimeType: "text/markdown",
        size: new TextEncoder().encode(SKILL_MD).byteLength,
      },
    ]);
  });
});

describe("resources/read", () => {
  it("returns markdown as text", async () => {
    await ingest();
    const { result } = await rpc<{ contents: { uri: string; text?: string; mimeType?: string }[] }>("resources/read", {
      uri: `skill://${ID}/references/GUIDE.md`,
    });
    expect(result!.contents).toEqual([{ uri: `skill://${ID}/references/GUIDE.md`, mimeType: "text/markdown", text: "# Guide\nMedium heat.\n" }]);
  });

  it("returns other files as bytes (base64 blob)", async () => {
    await ingest();
    const { result } = await rpc<{ contents: { blob?: string; text?: string }[] }>("resources/read", { uri: `skill://${ID}/assets/pan.png` });
    const [content] = result!.contents;
    expect(content!.text).toBeUndefined();
    expect(Uint8Array.from(atob(content!.blob!), (c) => c.charCodeAt(0))).toEqual(FILES["assets/pan.png"]);
  });

  it("reads R2 by the manifest digest, never by the request path", async () => {
    await ingest();
    const get = vi.spyOn(env.SKILL_FILES, "get");
    await rpc("resources/read", { uri: `skill://${ID}/references/GUIDE.md` });
    const expected = await guideSha();
    expect(get.mock.calls.map((c) => c[0])).toEqual([`files/${expected}`]);
  });

  it("a path not in the manifest is -32602 and touches no R2 object", async () => {
    await ingest();
    const get = vi.spyOn(env.SKILL_FILES, "get");
    for (const path of ["references/NOPE.md", "../other/SKILL.md", "files/abc"]) {
      const { error } = await rpc("resources/read", { uri: `skill://${ID}/${path}` });
      expect(error!.code).toBe(-32602);
    }
    expect(get).not.toHaveBeenCalled();
  });

  it("a uri of another skill is -32602", async () => {
    await ingest();
    await ingest("cooking/boil-an-egg", { "SKILL.md": SKILL_MD.replace("fry-an-egg", "boil-an-egg") });
    const { error } = await rpc("resources/read", { uri: "skill://cooking/boil-an-egg/SKILL.md" });
    expect(error!.code).toBe(-32602);
  });

  it("a manifest entry whose R2 object is missing is logged and answered as not found", async () => {
    await ingest();
    const digest = await guideSha();
    await env.SKILL_FILES.delete(`files/${digest}`);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { error } = await rpc("resources/read", { uri: `skill://${ID}/references/GUIDE.md` });
    expect(error!.code).toBe(-32602);
    expect(log).toHaveBeenCalledWith("skill file missing in R2", ID, `files/${digest}`);
  });
});

describe("routing and limits", () => {
  it("an unknown skill id is HTTP 404 in the central error format", async () => {
    const res = await post("/s/cooking/nothing/mcp", { jsonrpc: "2.0", id: 1, method: "skills/list", params: {} });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: { code: "not_found", message: "Unknown skill: cooking/nothing" } });
  });

  it("an invalid skill id is 404 without touching D1", async () => {
    const prepare = vi.spyOn(env.DB, "prepare");
    const res = await post("/s/Cooking/BAD_id/mcp", { jsonrpc: "2.0", id: 1, method: "skills/list", params: {} });
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("not_found");
    expect(prepare).not.toHaveBeenCalled();
  });

  it("GET answers 405 (stateless server, no SSE stream)", async () => {
    await ingest();
    const res = await exports.default.fetch(`http://x/s/${ID}/mcp`, { headers: { accept: "text/event-stream" } });
    expect(res.status).toBe(405);
  });

  it("rate limits per IP", async () => {
    // One fixed rate-limit window: requests straddling a minute boundary would reset the count.
    const now = vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
    onTestFinished(() => now.mockRestore());
    await ingest();
    const body = { jsonrpc: "2.0", id: 1, method: "skills/list", params: {} };
    for (let i = 0; i < 60; i++) expect((await post(`/s/${ID}/mcp`, body, "10.9.9.9")).status).toBe(200);
    const res = await post(`/s/${ID}/mcp`, body, "10.9.9.9");
    expect(res.status).toBe(429);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("rate_limited");
  });
});
