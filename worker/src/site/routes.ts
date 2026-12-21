import { isCompany } from "../lib/access";
import { AppError } from "../lib/errors";
import type { Handler, Route } from "../lib/router";
import { catalogHandler } from "./catalog";
import { docPageHandler, docTwinHandler } from "./docs";
import { llmsTxtHandler } from "./llms-txt";
import { catalogTwinHandler, skillTwinHandler } from "./markdown-twin";
import { robotsHandler, sitemapHandler } from "./seo";
import { skillPageHandler } from "./skill-page";

// Company instance (M22): the site is private, so no sitemap or llms.txt, and robots.txt disallows everything.
const publicOnly =
  (handler: Handler): Handler =>
  (request, env, params, identity) => {
    if (isCompany(env)) throw new AppError("not_found", `No route for GET ${new URL(request.url).pathname}`, 404);
    return handler(request, env, params, identity);
  };
const robots: Handler = (request, env) =>
  isCompany(env)
    ? new Response("User-agent: *\nDisallow: /\n", { headers: { "content-type": "text/plain; charset=utf-8" } })
    : robotsHandler(request, env);

// Routes owned by UI-1, UI-2; registered in index.ts. Markdown twins (`<url>.md`) come before the pages they mirror.
export const routes: Route[] = [
  { method: "GET", path: "/", handler: catalogHandler },
  { method: "GET", path: "/index.md", handler: catalogTwinHandler },
  { method: "GET", path: "/skills/:id+.md", handler: skillTwinHandler },
  { method: "GET", path: "/skills/:id+", handler: skillPageHandler },
  { method: "GET", path: "/docs/:page.md", handler: docTwinHandler },
  { method: "GET", path: "/docs/:page", handler: docPageHandler },
  { method: "GET", path: "/llms.txt", handler: publicOnly(llmsTxtHandler) },
  { method: "GET", path: "/sitemap.xml", handler: publicOnly(sitemapHandler) },
  { method: "GET", path: "/robots.txt", handler: robots },
];
