import { handle, type Route } from "./lib/router";

const routes: Route[] = [{ method: "GET", path: "/health", handler: () => Response.json({ ok: true }) }];

export default {
  fetch(request, env) {
    return handle(request, env, routes);
  },
} satisfies ExportedHandler<Env>;
