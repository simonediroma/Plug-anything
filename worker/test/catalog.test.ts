import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { parseSkillMd } from "../src/catalog/frontmatter";
import { getSkill, getVersionFiles } from "../src/catalog/store";
import { fakeAiAndVectorize } from "./fakes";

type File = { path: string; content: string | Uint8Array };

function skillMd(name: string, extra = ""): string {
  return `---\nname: ${name}\ndescription: Fry an egg.\nlicense: MIT\n${extra}---\n\n# Body\n`;
}

function b64(content: string | Uint8Array): string {
  const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

const PROV = { onBehalfOf: "simonediroma", sources: [] };

function ingest(
  id: string,
  files: File[],
  token: string | null = "test-token",
  provenance: unknown = PROV,
  extra: Record<string, unknown> = {},
): Promise<Response> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (token !== null) headers.authorization = `Bearer ${token}`;
  const body = JSON.stringify({ id, files: files.map((f) => ({ path: f.path, contentBase64: b64(f.content) })), provenance, ...extra });
  return exports.default.fetch("http://x/admin/ingest", { method: "POST", headers, body });
}

async function errorCode(res: Response): Promise<string> {
  return ((await res.json()) as { error: { code: string } }).error.code;
}

const egg = (extra: File[] = []): File[] => [{ path: "SKILL.md", content: skillMd("fry-an-egg") }, ...extra];

describe("parseSkillMd", () => {
  it("reads name, description, license", () => {
    expect(parseSkillMd(skillMd("fry-an-egg"))).toEqual({ name: "fry-an-egg", description: "Fry an egg.", license: "MIT", embodied: null });
  });

  it("license is optional", () => {
    expect(parseSkillMd("---\nname: a\ndescription: d\n---\n").license).toBeNull();
  });

  it.each([
    ["no frontmatter", "# hi"],
    ["missing name", "---\ndescription: d\n---\n"],
    ["missing description", "---\nname: a\n---\n"],
    ["uppercase name", "---\nname: Fry\ndescription: d\n---\n"],
    ["leading hyphen", "---\nname: -fry\ndescription: d\n---\n"],
    ["double hyphen", "---\nname: fry--egg\ndescription: d\n---\n"],
    ["name > 64", `---\nname: ${"a".repeat(65)}\ndescription: d\n---\n`],
    ["description > 1024", `---\nname: a\ndescription: ${"d".repeat(1025)}\n---\n`],
    ["invalid yaml", "---\nname: [a\ndescription: d\n---\n"],
  ])("rejects %s", (_label, text) => {
    expect(() => parseSkillMd(text)).toThrow();
  });
});

describe("POST /admin/ingest", () => {
  beforeEach(async () => {
    fakeAiAndVectorize();
    await env.DB.batch([env.DB.prepare("DELETE FROM skill_scores"), env.DB.prepare("DELETE FROM test_runs"), env.DB.prepare("DELETE FROM skill_files"), env.DB.prepare("DELETE FROM skill_versions"), env.DB.prepare("DELETE FROM skills")]);
    const { objects } = await env.SKILL_FILES.list();
    if (objects.length) await env.SKILL_FILES.delete(objects.map((o) => o.key));
  });

  it("401 without token", async () => {
    const res = await ingest("cooking/fry-an-egg", egg(), null);
    expect(res.status).toBe(401);
    expect(await errorCode(res)).toBe("unauthorized");
  });

  it("401 with wrong token", async () => {
    const res = await ingest("cooking/fry-an-egg", egg(), "wrong");
    expect(res.status).toBe(401);
  });

  it("stores a new skill as unverified with its files", async () => {
    const res = await ingest("cooking/fry-an-egg", egg([{ path: "references/embodied.md", content: "pan" }]));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string; version: string; created: boolean };
    expect(body.id).toBe("cooking/fry-an-egg");
    expect(body.version).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(body.created).toBe(true);

    const skill = await getSkill(env, "cooking/fry-an-egg");
    expect(skill).toMatchObject({ name: "fry-an-egg", status: "unverified", has_embodied: 1, license: "MIT", current_version: body.version });

    const files = await getVersionFiles(env, body.version);
    expect(files.map((f) => f.path)).toEqual(["SKILL.md", "references/embodied.md"]);
    for (const f of files) {
      const obj = await env.SKILL_FILES.get(`files/${f.sha256}`);
      expect(obj).not.toBeNull();
      expect(obj!.size).toBe(f.size);
    }
  });

  it("same content twice → one version; one byte changed → new current version", async () => {
    const first = (await (await ingest("cooking/fry-an-egg", egg())).json()) as { version: string; created: boolean };
    const again = (await (await ingest("cooking/fry-an-egg", egg())).json()) as { version: string; created: boolean };
    expect(again).toEqual({ id: "cooking/fry-an-egg", version: first.version, created: false });

    const changed = egg();
    changed[0]!.content = skillMd("fry-an-egg") + "!";
    const next = (await (await ingest("cooking/fry-an-egg", changed)).json()) as { version: string; created: boolean };
    expect(next.created).toBe(true);
    expect(next.version).not.toBe(first.version);
    expect((await getSkill(env, "cooking/fry-an-egg"))?.current_version).toBe(next.version);

    const { results } = await env.DB.prepare("SELECT COUNT(*) AS n FROM skill_versions WHERE skill_id = ?")
      .bind("cooking/fry-an-egg")
      .all<{ n: number }>();
    expect(results[0]!.n).toBe(2);
  });

  it("a shared file is stored once in R2", async () => {
    const shared = { path: "references/common.md", content: "same bytes" };
    await ingest("cooking/fry-an-egg", egg([shared]));
    const changed = egg([shared]);
    changed[0]!.content = skillMd("fry-an-egg") + "v2";
    await ingest("cooking/fry-an-egg", changed);
    const list = await env.SKILL_FILES.list({ prefix: "files/" });
    expect(list.objects.length).toBe(3); // SKILL.md v1, SKILL.md v2, common.md once
  });

  it("a new version resets status and measured scores", async () => {
    const v1 = (await (await ingest("cooking/fry-an-egg", egg())).json()) as { version: string };
    await env.DB.prepare("UPDATE skills SET status = 'verified', score_with = 80, score_without = 40, score_model = 'm', score_tasks = 3 WHERE id = ?")
      .bind("cooking/fry-an-egg")
      .run();
    const same = await ingest("cooking/fry-an-egg", egg());
    expect(same.status).toBe(200);
    expect((await getSkill(env, "cooking/fry-an-egg"))?.status).toBe("verified");

    const changed = egg();
    changed[0]!.content += "x";
    await ingest("cooking/fry-an-egg", changed);
    const skill = await getSkill(env, "cooking/fry-an-egg");
    expect(skill).toMatchObject({ status: "unverified", score_with: null, score_without: null, score_model: null, score_tasks: null });
    expect(skill?.current_version).not.toBe(v1.version);
  });

  async function expect400(id: string, files: File[], code: string): Promise<void> {
    const res = await ingest(id, files);
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe(code);
    const { results } = await env.DB.prepare("SELECT COUNT(*) AS n FROM skills").all<{ n: number }>();
    expect(results[0]!.n).toBe(0);
    expect((await env.SKILL_FILES.list()).objects.length).toBe(0);
  }

  it("400 when folder name ≠ frontmatter name; nothing written", async () => {
    await expect400("cooking/boil-an-egg", egg(), "name_mismatch");
  });

  it("400 on invalid id", async () => {
    await expect400("Cooking/fry-an-egg", egg(), "invalid_id");
  });

  it("400 without SKILL.md", async () => {
    await expect400("cooking/fry-an-egg", [{ path: "README.md", content: "x" }], "invalid_frontmatter");
  });

  it("400 with more than 512 files", async () => {
    const many = Array.from({ length: 512 }, (_, i) => ({ path: `references/f${i}.md`, content: `${i}` }));
    await expect400("cooking/fry-an-egg", egg(many), "too_many_files");
  });

  it("400 above 16 MiB", async () => {
    const big = new Uint8Array(16 * 1024 * 1024);
    await expect400("cooking/fry-an-egg", egg([{ path: "references/big.bin", content: big }]), "too_large");
  });

  it.each(["../etc/passwd", "/abs.md", "references\\x.md", "references/../SKILL.md", "a//b.md", "./x.md", ""])(
    "400 on unsafe path %j",
    async (path) => {
      await expect400("cooking/fry-an-egg", egg([{ path, content: "x" }]), "invalid_path");
    },
  );

  it("400 on duplicate path", async () => {
    await expect400("cooking/fry-an-egg", egg([{ path: "SKILL.md", content: skillMd("fry-an-egg") }]), "invalid_path");
  });

  it("400 on invalid base64 or malformed body", async () => {
    const res = await exports.default.fetch("http://x/admin/ingest", {
      method: "POST",
      headers: { authorization: "Bearer test-token" },
      body: JSON.stringify({ id: "cooking/fry-an-egg", files: [{ path: "SKILL.md", contentBase64: "%%%" }] }),
    });
    expect(res.status).toBe(400);
    const res2 = await exports.default.fetch("http://x/admin/ingest", {
      method: "POST",
      headers: { authorization: "Bearer test-token" },
      body: "not json",
    });
    expect(res2.status).toBe(400);
  });

  it("413 when the body exceeds the limit", async () => {
    const res = await exports.default.fetch("http://x/admin/ingest", {
      method: "POST",
      headers: { authorization: "Bearer test-token" },
      body: new Uint8Array(23 * 1024 * 1024),
    });
    expect(res.status).toBe(413);
    expect(await errorCode(res)).toBe("payload_too_large");
  });

  it("stores provenance", async () => {
    const provenance = {
      onBehalfOf: "octocat",
      createdByAgent: "claude-code",
      sources: ["https://example.com/eggs"],
      origin: { repo: "acme/skills", commit: "a".repeat(40) },
    };
    expect((await ingest("cooking/fry-an-egg", egg(), "test-token", provenance)).status).toBe(200);
    expect(await getSkill(env, "cooking/fry-an-egg")).toMatchObject({
      on_behalf_of: "octocat",
      created_by_agent: "claude-code",
      origin_repo: "acme/skills",
      origin_commit: "a".repeat(40),
      source_urls: '["https://example.com/eggs"]',
    });
  });

  it("a new version updates provenance", async () => {
    await ingest("cooking/fry-an-egg", egg());
    const changed = egg();
    changed[0]!.content += "x";
    await ingest("cooking/fry-an-egg", changed, "test-token", { onBehalfOf: "octocat", sources: [] });
    expect((await getSkill(env, "cooking/fry-an-egg"))?.on_behalf_of).toBe("octocat");
  });

  it("stores the PR author's GitHub id sent by CI next to the provenance (CR-3)", async () => {
    expect((await ingest("cooking/fry-an-egg", egg(), "test-token", PROV, { onBehalfOfId: 1937788 })).status).toBe(200);
    expect(await getSkill(env, "cooking/fry-an-egg")).toMatchObject({ on_behalf_of: "simonediroma", on_behalf_of_id: 1937788 });
    // Re-ingesting identical content stays a no-op, whatever id comes with it.
    const again = await ingest("cooking/fry-an-egg", egg(), "test-token", PROV, { onBehalfOfId: 42 });
    expect(await again.json()).toMatchObject({ created: false });
    expect((await getSkill(env, "cooking/fry-an-egg"))?.on_behalf_of_id).toBe(1937788);
    // A new version without an id is not attributed to any account.
    const changed = egg();
    changed[0]!.content += "x";
    expect((await ingest("cooking/fry-an-egg", changed)).status).toBe(200);
    expect((await getSkill(env, "cooking/fry-an-egg"))?.on_behalf_of_id).toBeNull();
  });

  it.each([[0], [-1], [1.5], ["1937788"], [null], [2 ** 53]])("400 on an invalid onBehalfOfId: %s", async (onBehalfOfId) => {
    const res = await ingest("cooking/fry-an-egg", egg(), "test-token", PROV, { onBehalfOfId });
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe("invalid_request");
    expect(await getSkill(env, "cooking/fry-an-egg")).toBeNull();
  });

  it("never takes the GitHub id from PROVENANCE.json", async () => {
    const res = await ingest("cooking/fry-an-egg", egg(), "test-token", { ...PROV, onBehalfOfId: 1 });
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe("invalid_provenance");
  });

  it.each([
    ["null", null],
    ["not an object", "x"],
    ["bad login", { onBehalfOf: "-bad", sources: [] }],
    ["sources not array", { onBehalfOf: "a", sources: "https://x" }],
    ["non-http source", { onBehalfOf: "a", sources: ["javascript:alert(1)"] }],
    ["agent > 100", { onBehalfOf: "a", sources: [], createdByAgent: "x".repeat(101) }],
    ["bad origin repo", { onBehalfOf: "a", sources: [], origin: { repo: "nope", commit: "a".repeat(40) } }],
    ["bad origin commit", { onBehalfOf: "a", sources: [], origin: { repo: "a/b", commit: "abc" } }],
    ["unknown field", { onBehalfOf: "a", sources: [], extra: 1 }],
  ])("400 on invalid provenance: %s", async (_label, provenance) => {
    const res = await ingest("cooking/fry-an-egg", egg(), "test-token", provenance);
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe("invalid_provenance");
  });

  it.each([["GPL-3.0"], [null]])("400 when the license is not allowed: %s", async (license) => {
    const md = license ? skillMd("fry-an-egg").replace("license: MIT", `license: ${license}`) : skillMd("fry-an-egg").replace("license: MIT\n", "");
    await expect400("cooking/fry-an-egg", [{ path: "SKILL.md", content: md }], "license_not_allowed");
  });

  it("400 when identical content already belongs to another skill", async () => {
    await ingest("cooking/fry-an-egg", egg());
    const res = await ingest("breakfast/fry-an-egg", egg());
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe("duplicate_content");
  });
});
