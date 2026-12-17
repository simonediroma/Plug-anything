import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { embodiedMeta, parseSkillMd } from "../src/catalog/frontmatter";
import { parseProvenance } from "../src/catalog/provenance";
import { ingestSkill } from "../src/catalog/store";
import { fakeAiAndVectorize } from "./fakes";
import eggSkill from "../../skills/cooking/fry-an-egg/SKILL.md";
import eggEmbodied from "../../skills/cooking/fry-an-egg/references/embodied.md";
import kungFuSkill from "../../skills/martial-arts/kung-fu/SKILL.md";
import kungFuEmbodied from "../../skills/martial-arts/kung-fu/references/embodied.md";
import kungFuPhysics from "../../skills/martial-arts/kung-fu/references/physics.md";
import maBu from "../../skills/martial-arts/kung-fu/references/stances/ma-bu.md";

type Entry = { uri: string; frontmatter: Record<string, unknown>; _meta?: Record<string, unknown> };
type RpcResponse<T> = { result?: T; error?: { code: number; message: string } };

const enc = (s: string) => new TextEncoder().encode(s);
const DEMOS: Record<string, Record<string, string>> = {
  "cooking/fry-an-egg": { "SKILL.md": eggSkill, "references/embodied.md": eggEmbodied },
  "martial-arts/kung-fu": {
    "SKILL.md": kungFuSkill,
    "references/embodied.md": kungFuEmbodied,
    "references/physics.md": kungFuPhysics,
    "references/stances/ma-bu.md": maBu,
  },
};

const skillMd = (metadata: string) => `---\nname: x\ndescription: d\nlicense: MIT\nmetadata:\n${metadata}\n---\n`;

let ip = 0;
async function list(path: string): Promise<Entry[]> {
  const res = await exports.default.fetch(`http://x${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "cf-connecting-ip": `10.11.0.${++ip}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "skills/list", params: {} }),
  });
  const text = await res.text();
  const data = text.split("\n").find((l) => l.startsWith("data: "));
  return (JSON.parse(data ? data.slice("data: ".length) : text) as RpcResponse<{ skills: Entry[] }>).result!.skills;
}

async function ingestDemo(id: string) {
  const files = Object.entries(DEMOS[id]!).map(([path, text]) => ({ path, bytes: enc(text) }));
  await ingestSkill(env, { id, files }, { onBehalfOf: "simonediroma", reviewedBy: "reviewer", sources: [] });
}

beforeEach(async () => {
  await env.DB.batch([env.DB.prepare("DELETE FROM skill_files"), env.DB.prepare("DELETE FROM skill_versions"), env.DB.prepare("DELETE FROM skills")]);
  const listed = await env.SKILL_FILES.list();
  await Promise.all(listed.objects.map((o) => env.SKILL_FILES.delete(o.key)));
  fakeAiAndVectorize();
});

describe("embodied metadata", () => {
  it("reads the comma-separated metadata keys", () => {
    const meta = parseSkillMd(
      skillMd('  io.pluganything/embodiment: "manipulator, humanoid"\n  io.pluganything/sensors: "camera,thermometer "\n  io.pluganything/actuators: gripper'),
    );
    expect(meta.embodied).toEqual({ embodiment: ["manipulator", "humanoid"], sensors: ["camera", "thermometer"], actuators: ["gripper"] });
  });

  it("is null without embodied keys; missing keys are empty lists", () => {
    expect(parseSkillMd(skillMd("  author: someone")).embodied).toBeNull();
    expect(embodiedMeta({ metadata: { "io.pluganything/sensors": "camera" } })).toEqual({ embodiment: [], sensors: ["camera"], actuators: [] });
  });

  it("rejects a non-string embodied value (Agent Skills metadata is a string map)", () => {
    expect(() => parseSkillMd(skillMd("  io.pluganything/sensors:\n    - camera"))).toThrow(/io\.pluganything\/sensors must be a string/);
  });

  it("PROVENANCE.json accepts reviewedBy as a GitHub login only", () => {
    expect(parseProvenance({ onBehalfOf: "a", reviewedBy: "octo-cat", sources: [] }).reviewedBy).toBe("octo-cat");
    expect(() => parseProvenance({ onBehalfOf: "a", reviewedBy: "not a login", sources: [] })).toThrow(/reviewedBy/);
  });
});

describe("skills/list _meta[io.pluganything/embodied]", () => {
  it("the dedicated server exposes the embodied data and resource of each demo skill", async () => {
    await ingestDemo("cooking/fry-an-egg");
    await ingestDemo("martial-arts/kung-fu");

    const [egg] = await list("/s/cooking/fry-an-egg/mcp");
    expect(egg!._meta).toEqual({
      "io.pluganything/embodied": {
        embodiment: ["manipulator"],
        sensors: ["camera", "thermometer"],
        actuators: ["gripper", "spatula"],
        resource: "skill://cooking/fry-an-egg/references/embodied.md",
      },
    });
    const [kungFu] = await list("/s/martial-arts/kung-fu/mcp");
    expect(kungFu!._meta!["io.pluganything/embodied"]).toMatchObject({
      embodiment: ["humanoid"],
      resource: "skill://martial-arts/kung-fu/references/embodied.md",
    });
  });

  it("the hub keeps it next to the origin", async () => {
    await ingestDemo("cooking/fry-an-egg");
    const [egg] = await list("/mcp");
    expect(Object.keys(egg!._meta!).sort()).toEqual(["io.pluganything/embodied", "io.pluganything/origin"]);
  });

  it("a skill without embodied metadata has no _meta", async () => {
    await ingestSkill(env, { id: "t/plain", files: [{ path: "SKILL.md", bytes: enc("---\nname: plain\ndescription: d\nlicense: MIT\n---\n") }] }, { onBehalfOf: "a", sources: [] });
    const [plain] = await list("/s/t/plain/mcp");
    expect(plain).not.toHaveProperty("_meta");
  });
});
