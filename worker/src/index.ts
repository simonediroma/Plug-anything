import { ingestHandler } from "./catalog/admin";
import { routes as registryRoutes } from "./hub/registry/routes";
import { mcpHandler } from "./hub/mcp";
import { routes as keyRoutes } from "./keys/routes";
import { handle, type Route } from "./lib/router";
import { routes as siteRoutes } from "./site/routes";
import { routes as skillRoutes } from "./skills/routes";
import { handleTestJob, type TestJob } from "./tests/consumer";

// Each module owns its route list, so parallel macros never edit this file for routes.
const routes: Route[] = [
  { method: "GET", path: "/health", handler: () => Response.json({ ok: true }) },
  { method: "POST", path: "/admin/ingest", handler: ingestHandler },
  { method: "POST", path: "/mcp", handler: mcpHandler },
  ...skillRoutes,
  ...registryRoutes,
  ...keyRoutes,
  ...siteRoutes,
];

export default {
  fetch(request, env) {
    return handle(request, env, routes);
  },
  // Measured tests (M7): max_batch_size = 1, one job per invocation.
  async queue(batch, env) {
    for (const msg of batch.messages) await handleTestJob(env, msg);
  },
} satisfies ExportedHandler<Env, TestJob>;
