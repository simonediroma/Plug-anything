import { ProtocolError, ProtocolErrorCode, type McpServer } from "@modelcontextprotocol/server";
import { SkillsExtension, type Skill, type SkillSource } from "@modelcontextprotocol/server/ext/skills";
import { ID_RE } from "../catalog/store";
import { skillSource } from "./source";

const PAGE_SIZE = 20;
const BASE = "skill://";
const MAX_ID_DEPTH = 10;

export function serverUrl(env: Env, id: string): string {
  return `${env.APP_URL}/s/${id}/mcp`;
}

// Manual install of the dedicated server, as one line for search/fetch results.
export function installHint(url: string): string {
  return `To install this skill's own server, add ${url} to your MCP host as a remote (Streamable HTTP) server.`;
}

// Declared extension field: the dedicated server a proxied skill comes from.
function withOrigin(env: Env, id: string, skill: Skill): Skill {
  return { ...skill, _meta: { ...skill._meta, "io.pluganything/origin": { serverUrl: serverUrl(env, id) } } };
}

// Ingested ids that `uri` may belong to, longest first. Ids are `/`-separated, so the uri alone is ambiguous.
async function idsFor(env: Env, uri: string): Promise<string[]> {
  if (!uri.startsWith(BASE)) return [];
  const segments = uri.slice(BASE.length).split("/").slice(0, MAX_ID_DEPTH);
  const candidates = segments.map((_, i) => segments.slice(0, i + 1).join("/")).filter((id) => ID_RE.test(id));
  if (candidates.length === 0) return [];
  const { results } = await env.DB.prepare(`SELECT id FROM skills WHERE id IN (${candidates.map(() => "?").join(", ")})`)
    .bind(...candidates)
    .all<{ id: string }>();
  return results.map((r) => r.id).sort((a, b) => b.length - a.length);
}

// The hub's SEP-2640 source: every call is delegated to the dedicated server's source (M2), so bytes and digests
// are the same; entries add only their origin server url. `skills/list` is paged by id (cursor = last id).
export function hubSkillSource(env: Env): SkillSource {
  return {
    async list({ cursor }, ctx) {
      if (cursor !== undefined && !ID_RE.test(cursor)) throw new ProtocolError(ProtocolErrorCode.InvalidParams, "Invalid cursor");
      const { results } = await env.DB.prepare("SELECT id FROM skills WHERE id > ? ORDER BY id LIMIT ?")
        .bind(cursor ?? "", PAGE_SIZE + 1)
        .all<{ id: string }>();
      const page = results.slice(0, PAGE_SIZE).map((r) => r.id);
      const skills: Skill[] = [];
      for (const id of page) {
        const source = await skillSource(env, id);
        if (source) skills.push(...(await source.list({}, ctx)).skills.map((s) => withOrigin(env, id, s)));
      }
      return results.length > PAGE_SIZE ? { skills, nextCursor: page[page.length - 1] } : { skills };
    },
    async get(uri, ctx) {
      for (const id of await idsFor(env, uri)) {
        const skill = await (await skillSource(env, id))?.get(uri, ctx);
        if (skill) return withOrigin(env, id, skill);
      }
      return undefined;
    },
    async read(uri, ctx) {
      for (const id of await idsFor(env, uri)) {
        const content = await (await skillSource(env, id))?.read(uri, ctx);
        if (content) return content;
      }
      return undefined;
    },
  };
}

// Mounts M2's SEP-2640 handlers on the hub (`attach` is @experimental: pinned SDK, see server.ts).
export function attachHubSkills(mcp: McpServer, env: Env): void {
  new SkillsExtension({ source: hubSkillSource(env) }).attach(mcp);
}
