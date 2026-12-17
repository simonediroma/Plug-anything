import { NAME_RE } from "../../catalog/frontmatter";
import { AppError } from "../../lib/errors";
import type { Params } from "../../lib/router";
import { cachedJson } from "./cache";
import { NAMESPACE, serverJson, versionOf, type RegistrySkill } from "./server-json";

// Read-only sub-registry following the MCP Registry OpenAPI (info.version 2025-12-01, vendored in
// worker/test/schemas/registry-openapi.yaml). One server per skill name, current version only. A name shared by
// two skills (different categories) belongs to the smallest id.
const DEFAULT_LIMIT = 30;
const MAX_LIMIT = 100;
// Request-derived parts of KV keys stay short and ASCII (KV keys ≤ 512 bytes).
const SEARCH_RE = /^[a-z0-9./_-]{0,64}$/i;
const VERSION_RE = /^[\w.+-]{1,64}$/;
const OWNERS = "WITH owners AS (SELECT min(id) AS id FROM skills GROUP BY name)";
const COLUMNS = "s.id, s.name, s.description, s.current_version";

function badRequest(message: string): AppError {
  return new AppError("invalid_request", message, 400);
}

const notFound = () => new AppError("not_found", "Server not found", 404);

export async function ownerIdForName(env: Env, name: string): Promise<string | null> {
  if (name.length > 64 || !NAME_RE.test(name)) return null;
  return env.DB.prepare("SELECT min(id) AS id FROM skills WHERE name = ?").bind(name).first<string | null>("id");
}

// `io.github.simonediroma/<name>` → <name>, validated before it reaches D1 or a KV key.
function skillName(serverName: string): string {
  const prefix = `${NAMESPACE}/`;
  const name = serverName.startsWith(prefix) ? serverName.slice(prefix.length) : "";
  if (name.length > 64 || !NAME_RE.test(name)) throw notFound();
  return name;
}

async function skillByName(env: Env, name: string): Promise<RegistrySkill> {
  const id = await ownerIdForName(env, name);
  if (!id) throw notFound();
  const skill = await env.DB.prepare(`SELECT ${COLUMNS} FROM skills s WHERE s.id = ?`).bind(id).first<RegistrySkill>();
  if (!skill) throw notFound();
  return skill;
}

function serverResponse(env: Env, skill: RegistrySkill) {
  return { server: serverJson(env, skill) };
}

export function listServersHandler(request: Request, env: Env): Promise<Response> {
  const q = new URL(request.url).searchParams;
  const limitParam = q.get("limit");
  const limit = limitParam === null ? DEFAULT_LIMIT : Number(limitParam);
  if (!/^\d+$/.test(limitParam ?? "0") || !Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw badRequest(`limit must be an integer from 1 to ${MAX_LIMIT}`);
  }
  // The cursor is the last skill name of the previous page.
  const cursor = q.get("cursor") ?? "";
  if (cursor !== "" && (cursor.length > 64 || !NAME_RE.test(cursor))) throw badRequest("Invalid cursor");
  const search = q.get("search") ?? "";
  if (!SEARCH_RE.test(search)) throw badRequest("search must be at most 64 letters, digits or . / _ -");
  const since = q.get("updated_since");
  const sinceMs = since === null ? 0 : Date.parse(since);
  if (Number.isNaN(sinceMs)) throw badRequest("updated_since must be an RFC 3339 date-time");
  const sinceIso = since === null ? "" : new Date(sinceMs).toISOString();
  const version = q.get("version") ?? "latest";
  if (!VERSION_RE.test(version)) throw badRequest("Invalid version");

  const key = `list:${limit}:${cursor}:${sinceIso}:${version}:${search}`;
  return cachedJson(request, env, key, async () => {
    const { results } = await env.DB.prepare(
      `${OWNERS} SELECT ${COLUMNS} FROM skills s JOIN owners o ON o.id = s.id
       WHERE s.name > ?1 AND instr(?2 || s.name, ?3) > 0 AND s.updated_at >= ?4
       ORDER BY s.name LIMIT ?5`,
    )
      .bind(cursor, `${NAMESPACE}/`, search, sinceIso, limit + 1)
      .all<RegistrySkill>();
    // Only the current version of each server exists here, so `latest` filters nothing.
    const scanned = results.slice(0, limit);
    const page = version === "latest" ? scanned : scanned.filter((s) => versionOf(s.current_version) === version);
    const next = results.length > limit ? results[limit - 1]!.name : undefined;
    return { servers: page.map((s) => serverResponse(env, s)), metadata: { count: page.length, ...(next ? { nextCursor: next } : {}) } };
  });
}

// `GET /v0/servers/:name`: the latest version of one server.
export function getServerHandler(request: Request, env: Env, { name = "" }: Params): Promise<Response> {
  const n = skillName(name);
  return cachedJson(request, env, `server:${n}`, async () => serverResponse(env, await skillByName(env, n)));
}

export function listVersionsHandler(request: Request, env: Env, { name = "" }: Params): Promise<Response> {
  const n = skillName(name);
  return cachedJson(request, env, `versions:${n}`, async () => ({ servers: [serverResponse(env, await skillByName(env, n))], metadata: { count: 1 } }));
}

export function getVersionHandler(request: Request, env: Env, { name = "", version = "" }: Params): Promise<Response> {
  const n = skillName(name);
  if (!VERSION_RE.test(version)) throw notFound();
  return cachedJson(request, env, `version:${n}:${version}`, async () => {
    const skill = await skillByName(env, n);
    if (version !== "latest" && version !== versionOf(skill.current_version)) throw notFound();
    return serverResponse(env, skill);
  });
}
