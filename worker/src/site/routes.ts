import type { Route } from "../lib/router";
import { catalogHandler } from "./catalog";
import { robotsHandler, sitemapHandler } from "./seo";
import { skillPageHandler } from "./skill-page";

// Routes owned by UI-1, UI-2; registered in index.ts.
export const routes: Route[] = [
  { method: "GET", path: "/", handler: catalogHandler },
  { method: "GET", path: "/skills/:id+", handler: skillPageHandler },
  { method: "GET", path: "/sitemap.xml", handler: sitemapHandler },
  { method: "GET", path: "/robots.txt", handler: robotsHandler },
];
