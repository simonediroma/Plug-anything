import { routes as adminRoutes } from "./admin/routes";
import { routes as agentRoutes } from "./agents/routes";
import { routes as benchmarkRoutes } from "./benchmarks/routes";
import { ingestHandler } from "./catalog/admin";
import { routes as ardRoutes } from "./hub/ard/routes";
import { routes as registryRoutes } from "./hub/registry/routes";
import { routes as externalRoutes } from "./external/routes";
import { routes as exportRoutes } from "./exports/routes";
import { mcpHandler } from "./hub/mcp";
import { routes as keyRoutes } from "./keys/routes";
import type { Route } from "./lib/router";
import { routes as siteRoutes } from "./site/routes";
import { routes as skillRoutes } from "./skills/routes";
import { routes as testRoutes } from "./tests/routes";

// The route table (moved out of index.ts in M22 so tests can walk every route).
// Each module owns its route list, so parallel macros never edit this file for routes.
export const routes: Route[] = [
  { method: "GET", path: "/health", handler: () => Response.json({ ok: true }) },
  { method: "POST", path: "/admin/ingest", handler: ingestHandler },
  { method: "POST", path: "/mcp", handler: mcpHandler },
  ...skillRoutes,
  ...registryRoutes,
  ...ardRoutes,
  ...externalRoutes,
  ...keyRoutes,
  ...exportRoutes, // before siteRoutes: /skills/:id+ would match export paths
  ...siteRoutes,
  ...benchmarkRoutes,
  ...adminRoutes,
  ...agentRoutes,
  ...testRoutes,
];
