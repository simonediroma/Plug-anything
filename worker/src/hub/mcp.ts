import { createMcpHandler, ProtocolError, ProtocolErrorCode, Server, type Tool } from "@modelcontextprotocol/server";
import { getSkill, getVersionFiles } from "../catalog/store";
import { enforceRateLimit } from "../lib/ratelimit";
import { DEFAULT_TOKEN_BUDGET, MAX_QUERY_CHARS, searchSkills, type SearchArgs } from "./search";

const RATE_LIMIT_PER_MINUTE = 60;
const MAX_BODY_BYTES = 64 * 1024;

// OpenAI MCP `search`/`fetch` shape.
const TOOLS: Tool[] = [
  {
    name: "search",
    description:
      "Search agent skills. Verified skills (measured with/without) rank first. Each result's text gives the skill URI, its SEP-2640 server URL, status and measured score if any.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: `What the agent needs to do (first ${MAX_QUERY_CHARS} characters are used)` },
        context: {
          type: "object",
          properties: {
            agentType: { type: "string", enum: ["software", "robot"], description: "robot: only skills with an embodied layer" },
            license: { type: "string", description: "SPDX id, e.g. MIT" },
          },
        },
        maxTokenBudget: { type: "integer", minimum: 100, description: `Response size cap in tokens (default ${DEFAULT_TOKEN_BUDGET})` },
      },
      required: ["query"],
    },
  },
  {
    name: "fetch",
    description: "Fetch a skill's current SKILL.md and metadata (license, status, measured scores) by id.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
  },
];

function invalid(message: string): never {
  throw new ProtocolError(ProtocolErrorCode.InvalidParams, message);
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function parseSearchArgs(a: Record<string, unknown>): SearchArgs {
  if (typeof a.query !== "string" || a.query.trim() === "") invalid("query must be a non-empty string");
  const args: SearchArgs = { query: a.query };
  if (a.context !== undefined) {
    if (!isObject(a.context)) invalid("context must be an object");
    const { agentType, license } = a.context;
    if (agentType !== undefined && agentType !== "software" && agentType !== "robot") invalid('context.agentType must be "software" or "robot"');
    if (license !== undefined && typeof license !== "string") invalid("context.license must be a string");
    args.context = { agentType, license };
  }
  if (a.maxTokenBudget !== undefined) {
    if (!Number.isInteger(a.maxTokenBudget) || (a.maxTokenBudget as number) < 100) invalid("maxTokenBudget must be an integer ≥ 100");
    args.maxTokenBudget = a.maxTokenBudget as number;
  }
  return args;
}

async function fetchSkill(env: Env, id: string) {
  const skill = await getSkill(env, id);
  if (!skill) invalid(`Unknown skill id: ${id}`);
  const file = (await getVersionFiles(env, skill.current_version)).find((f) => f.path === "SKILL.md");
  const obj = file && (await env.SKILL_FILES.get(`files/${file.sha256}`));
  if (!obj) throw new ProtocolError(ProtocolErrorCode.InternalError, "Skill content unavailable");
  // Skill text is returned as data only: never interpreted.
  return {
    id: skill.id,
    title: skill.name,
    url: `${env.APP_URL}/skills/${skill.id}`,
    text: await obj.text(),
    metadata: {
      license: skill.license,
      status: skill.status,
      score_with: skill.score_with,
      score_without: skill.score_without,
      score_model: skill.score_model,
      score_tasks: skill.score_tasks,
    },
  };
}

function createServer(env: Env): Server {
  const server = new Server({ name: "plug-anything", version: "0.0.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler("tools/list", () => ({ tools: TOOLS }));
  // Low-level handler so tool errors surface as JSON-RPC errors, not isError results.
  server.setRequestHandler("tools/call", async (request) => {
    const { name, arguments: raw = {} } = request.params;
    if (!isObject(raw)) invalid("arguments must be an object");
    if (name === "search") {
      const response = await searchSkills(env, parseSearchArgs(raw));
      const content = [JSON.stringify({ results: response.results }), ...response.warnings].map((text) => ({ type: "text" as const, text }));
      return { content };
    }
    if (name === "fetch") {
      if (typeof raw.id !== "string") invalid("id must be a string");
      return { content: [{ type: "text" as const, text: JSON.stringify(await fetchSkill(env, raw.id)) }] };
    }
    invalid(`Unknown tool: ${name}`);
  });
  return server;
}

export async function mcpHandler(request: Request, env: Env): Promise<Response> {
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  await enforceRateLimit(env.CACHE, `mcp:${ip}`, RATE_LIMIT_PER_MINUTE);
  return createMcpHandler(() => createServer(env), { maxRequestBodySize: MAX_BODY_BYTES }).fetch(request);
}
