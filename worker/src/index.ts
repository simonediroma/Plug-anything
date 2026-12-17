import { ingestHandler } from "./catalog/admin";
import { mcpHandler } from "./hub/mcp";
import { handle, type Route } from "./lib/router";

const routes: Route[] = [
  { method: "GET", path: "/health", handler: () => Response.json({ ok: true }) },
  { method: "POST", path: "/admin/ingest", handler: ingestHandler },
  { method: "POST", path: "/mcp", handler: mcpHandler },
];

export default {
  fetch(request, env) {
    return handle(request, env, routes);
  },
} satisfies ExportedHandler<Env>;
