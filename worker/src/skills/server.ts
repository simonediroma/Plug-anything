import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { SkillsExtension } from "@modelcontextprotocol/server/ext/skills";
import { AppError } from "../lib/errors";
import { enforceRateLimit } from "../lib/ratelimit";
import type { Params } from "../lib/router";
import { skillSource } from "./source";

const RATE_LIMIT_PER_MINUTE = 60;
const MAX_BODY_BYTES = 64 * 1024;

// The only module that wires SEP-2640 to a server: `attach` is @experimental, so an SDK change touches this file only.
export async function skillServerHandler(request: Request, env: Env, params: Params): Promise<Response> {
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  await enforceRateLimit(env.CACHE, `skill-mcp:${ip}`, RATE_LIMIT_PER_MINUTE);
  const id = params.id!;
  const source = await skillSource(env, id);
  if (!source) throw new AppError("not_found", `Unknown skill: ${id}`, 404);
  const ext = new SkillsExtension({ source });
  return createMcpHandler(
    () => {
      const server = new McpServer({ name: `plug-anything/${id}`, version: "0.0.0" });
      ext.attach(server);
      return server;
    },
    { maxRequestBodySize: MAX_BODY_BYTES },
  ).fetch(request);
}
