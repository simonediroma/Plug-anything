import type { SkillSource } from "@modelcontextprotocol/server/ext/skills";
import { NAME_RE } from "../../catalog/frontmatter";
import { AppError } from "../../lib/errors";
import type { Params } from "../../lib/router";
import { skillSource } from "../../skills/source";
import { cachedJson, PUBLIC_HEADERS, rateLimit } from "./cache";
import { ownerIdForName } from "./registry-api";

// Agent Skills Discovery RFC v0.2.0 (github.com/cloudflare/agent-skills-discovery-rfc).
export const DISCOVERY_SCHEMA = "https://schemas.agentskills.io/discovery/0.2.0/schema.json";
const BASE = "/.well-known/agent-skills";
// Served over plain HTTP, outside an MCP request: skillSource() never reads the MCP context.
const NO_MCP_CONTEXT = {} as Parameters<SkillSource["read"]>[1];

// One `skill-md` entry per skill name (the smallest id owns a shared name). `digest` is the sha256 of SKILL.md
// stored for the current version at ingest — never recomputed.
export function indexHandler(request: Request, env: Env): Promise<Response> {
  return cachedJson(request, env, "well-known-index", async () => {
    const { results } = await env.DB.prepare(
      `WITH owners AS (SELECT min(id) AS id FROM skills GROUP BY name)
       SELECT s.name, s.description, f.sha256 FROM skills s JOIN owners o ON o.id = s.id
       JOIN skill_files f ON f.version_digest = s.current_version AND f.path = 'SKILL.md'
       ORDER BY s.name`,
    ).all<{ name: string; description: string; sha256: string }>();
    return {
      $schema: DISCOVERY_SCHEMA,
      skills: results.map((s) => ({
        name: s.name,
        type: "skill-md",
        description: s.description,
        url: `${BASE}/${s.name}/SKILL.md`,
        digest: `sha256:${s.sha256}`,
      })),
    };
  });
}

// `/.well-known/agent-skills/<name>/<path>`: SKILL.md and the files its relative links point to, read through
// M2's skillSource (manifest entries only). Content is untrusted: served as inert data, never rendered.
export async function fileHandler(request: Request, env: Env, { name = "", path = "" }: Params): Promise<Response> {
  if (!NAME_RE.test(name)) throw new AppError("not_found", "Unknown skill", 404);
  await rateLimit(request, env);
  const id = await ownerIdForName(env, name);
  const source = id ? await skillSource(env, id) : null;
  const uri = `skill://${id}/${path.split("/").map(encodeURIComponent).join("/")}`;
  const file = source ? await source.read(uri, NO_MCP_CONTEXT) : undefined;
  if (!file) throw new AppError("not_found", "Unknown skill file", 404);
  const headers = { ...PUBLIC_HEADERS, "content-security-policy": "default-src 'none'; sandbox" };
  if ("text" in file) return new Response(file.text, { headers: { ...headers, "content-type": `${file.mimeType ?? "text/plain"}; charset=utf-8` } });
  return new Response(file.bytes, { headers: { ...headers, "content-type": "application/octet-stream" } });
}
