import type { Route } from "../lib/router";
import { statsHandler } from "./dashboard";

// Admin dashboard (Basic auth). /admin/ is disallowed in robots.txt and every response is noindex.
export const routes: Route[] = [
  { method: "GET", path: "/admin/stats", handler: statsHandler },
  { method: "GET", path: "/admin/google/connect", handler: statsHandler },
  { method: "GET", path: "/admin/google/callback", handler: statsHandler },
];
