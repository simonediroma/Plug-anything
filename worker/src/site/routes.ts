import type { Route } from "../lib/router";
import { catalogHandler } from "./catalog";
import { docPageHandler, docTwinHandler } from "./docs";
import { llmsTxtHandler } from "./llms-txt";
import { catalogTwinHandler, skillTwinHandler } from "./markdown-twin";
import { robotsHandler, sitemapHandler } from "./seo";
import { skillPageHandler } from "./skill-page";

// Routes owned by UI-1, UI-2; registered in index.ts. Markdown twins (`<url>.md`) come before the pages they mirror.
export const routes: Route[] = [
  { method: "GET", path: "/", handler: catalogHandler },
  { method: "GET", path: "/index.md", handler: catalogTwinHandler },
  { method: "GET", path: "/skills/:id+.md", handler: skillTwinHandler },
  { method: "GET", path: "/skills/:id+", handler: skillPageHandler },
  { method: "GET", path: "/docs/:page.md", handler: docTwinHandler },
  { method: "GET", path: "/docs/:page", handler: docPageHandler },
  { method: "GET", path: "/llms.txt", handler: llmsTxtHandler },
  { method: "GET", path: "/sitemap.xml", handler: sitemapHandler },
  { method: "GET", path: "/robots.txt", handler: robotsHandler },
];
