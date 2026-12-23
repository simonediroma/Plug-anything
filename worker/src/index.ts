import { logRequest, mcpCalls } from "./admin/log";
import { touchAgentToken } from "./agents/store";
import { accessGate, instanceMode, MCP_PATH, type AccessIdentity } from "./lib/access";
import { AppError, errorResponse } from "./lib/errors";
import { handle } from "./lib/router";
import { routes } from "./routes";
import { handleExternalJob, isExternalJob, type ExternalJob } from "./external/consumer";
import { handleTestJob, type TestJob } from "./tests/consumer";

export default {
  async fetch(request, env, ctx) {
    const start = Date.now();
    // Company mode (M22): the Access check runs before routing, so no route can forget it. Fails closed.
    let res: Response;
    let mcp: Awaited<ReturnType<typeof mcpCalls>> | null = null;
    let identity: AccessIdentity | null = null;
    try {
      identity = await accessGate(request, env);
      mcp = request.method === "POST" && MCP_PATH.test(new URL(request.url).pathname) ? await mcpCalls(request) : null;
      res = await handle(request, env, routes, identity);
    } catch (err) {
      // Gate failures (network, KV, malformed keys) still answer in the central format, never the runtime's raw 500.
      if (err instanceof AppError) res = errorResponse(err.code, err.message, err.status);
      else {
        console.error("unhandled error", err instanceof Error ? err.name : typeof err);
        res = errorResponse("internal", "Internal error", 500);
      }
    }
    if (instanceMode(env) !== "public") {
      // Private instance: nothing indexed, nothing stored by a shared cache.
      res = new Response(res.body, res);
      res.headers.set("x-robots-tag", "noindex");
      res.headers.set("cache-control", "private, no-store");
    }
    // Admin dashboard log (admin/log.ts): after the response, never in its way.
    const tokenId = identity?.agentTokenId ?? "";
    ctx.waitUntil(logRequest(env, request, res, Date.now() - start, mcp, tokenId));
    if (tokenId) ctx.waitUntil(touchAgentToken(env, tokenId));
    return res;
  },
  // Measured tests (M7): max_batch_size = 1, one job per invocation.
  async queue(batch, env) {
    for (const msg of batch.messages) {
      if (isExternalJob(msg.body)) await handleExternalJob(env, msg as Message<ExternalJob>);
      else await handleTestJob(env, msg as Message<TestJob>);
    }
  },
} satisfies ExportedHandler<Env, TestJob | ExternalJob>;
