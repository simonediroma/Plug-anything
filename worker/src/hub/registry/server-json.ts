import { getSkill, ID_RE } from "../../catalog/store";
import { AppError } from "../../lib/errors";
import type { Params } from "../../lib/router";
import { cachedJson } from "./cache";

// Official server.json schema version (vendored in worker/test/schemas/server.schema.json).
export const SERVER_SCHEMA = "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json";
export const NAMESPACE = "io.github.simonediroma";
const DESCRIPTION_MAX = 100;

export type RegistrySkill = { id: string; name: string; description: string; current_version: string };

// Versions are content-addressed: the version string carries the start of the current version digest.
export function versionOf(digest: string): string {
  return `0.0.0+${digest.slice("sha256:".length, "sha256:".length + 12)}`;
}

function truncate(text: string, max: number): string {
  const chars = [...text];
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("")}…`;
}

export function serverJson(env: Env, skill: RegistrySkill) {
  return {
    $schema: SERVER_SCHEMA,
    name: `${NAMESPACE}/${skill.name}`,
    description: truncate(skill.description, DESCRIPTION_MAX),
    version: versionOf(skill.current_version),
    websiteUrl: `${env.APP_URL}/skills/${skill.id}`,
    remotes: [{ type: "streamable-http", url: `${env.APP_URL}/s/${skill.id}/mcp` }],
  };
}

export function serverJsonHandler(request: Request, env: Env, { id = "" }: Params): Promise<Response> {
  if (!ID_RE.test(id) || id.length > 200) throw new AppError("not_found", "Unknown skill", 404);
  return cachedJson(request, env, `server-json:${id}`, async () => {
    const skill = await getSkill(env, id);
    if (!skill) throw new AppError("not_found", "Unknown skill", 404);
    return serverJson(env, skill);
  });
}
