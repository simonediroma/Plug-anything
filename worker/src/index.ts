import { routes as adminRoutes } from "./admin/routes";
import { logRequest, mcpCalls } from "./admin/log";
import { ingestHandler } from "./catalog/admin";
import { routes as registryRoutes } from "./hub/registry/routes";
import { routes as exportRoutes } from "./exports/routes";
import { mcpHandler } from "./hub/mcp";
import { routes as keyRoutes } from "./keys/routes";
import { handle, type Route } from "./lib/router";
import { routes as siteRoutes } from "./site/routes";
import { routes as skillRoutes } from "./skills/routes";
import { handleTestJob, type TestJob } from "./tests/consumer";
import { routes as testRoutes } from "./tests/routes";

// Each module owns its route list, so parallel macros never edit this file for routes.
const routes: Route[] = [
  { method: "GET", path: "/health", handler: () => Response.json({ ok: true }) },
  { method: "POST", path: "/admin/ingest", handler: ingestHandler },
  { method: "POST", path: "/mcp", handler: mcpHandler },
  ...skillRoutes,
  ...registryRoutes,
  ...keyRoutes,
  ...exportRoutes, // before siteRoutes: /skills/:id+ would match export paths
  ...siteRoutes,
  ...adminRoutes,
  ...testRoutes,
];

export default {
  async fetch(request, env, ctx) {
    const start = Date.now();
    const mcp = request.method === "POST" && /^\/(mcp|s\/.+\/mcp)$/.test(new URL(request.url).pathname) ? await mcpCalls(request) : null;
    const res = await handle(request, env, routes);
    // Admin dashboard log (admin/log.ts): after the response, never in its way.
    ctx.waitUntil(logRequest(env, request, res, Date.now() - start, mcp));
    return res;
  },
  // Measured tests (M7): max_batch_size = 1, one job per invocation.
  async queue(batch, env) {
    for (const msg of batch.messages) await handleTestJob(env, msg);
  },
} satisfies ExportedHandler<Env, TestJob>;
