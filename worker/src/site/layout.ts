import type { SkillRow } from "../catalog/store";
import { isCompany } from "../lib/access";
import { DOCS } from "./docs";
import { html, type SafeHtml } from "./html";
import { seoHead, SITE_NAME, type Seo } from "./seo";

// Browsers keep a page a minute; the edge keeps it until the catalog changes (or 5 minutes).
const CACHE_CONTROL = "public, max-age=60, s-maxage=300";
const CSP = "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
// Cloudflare Web Analytics (cookieless) for the admin dashboard's Web tab: on only when its token is configured.
const BEACON_CSP = "default-src 'none'; style-src 'self'; script-src 'self' https://static.cloudflareinsights.com; connect-src https://cloudflareinsights.com; img-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

// Edge cache keyed by catalog version: any ingest (new row or updated_at) changes the key, which purges every page.
// Writers that change what a page shows (M7 status/scores) must bump `skills.updated_at`.
// A company instance (M22) never uses the shared edge cache: index.ts marks its responses private, no-store.
export async function cachedPage(env: Env, path: string, render: () => Promise<Response>, stamp = ""): Promise<Response> {
  if (isCompany(env)) return render();
  const v = await env.DB.prepare("SELECT count(*) AS n, max(updated_at) AS t FROM skills").first<{ n: number; t: string | null }>();
  const key = new URL(path, env.APP_URL);
  key.searchParams.set("__catalog", `${v?.n ?? 0}:${v?.t ?? ""}`);
  if (stamp) key.searchParams.set("__stamp", stamp); // content that does not come from the catalog (M29)
  const hit = await caches.default.match(key);
  if (hit) return hit;
  const res = await render();
  res.headers.set("cache-control", CACHE_CONTROL);
  await caches.default.put(key, res.clone());
  return res;
}

export function htmlPage(env: Env, seo: Seo, main: SafeHtml): Response {
  const beacon = String(env.CF_WEB_ANALYTICS_TOKEN);
  const page = html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${seoHead(env, seo)}
<link rel="stylesheet" href="/styles.css">
<script src="/search.js" defer></script>
${beacon && html`<script defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon="${JSON.stringify({ token: beacon })}"></script>`}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="site"><a class="brand" href="/">${SITE_NAME}</a><span>Agent skills you can load over MCP</span>
<nav aria-label="Docs">${DOCS.map((d) => html`<a href="/docs/${d.slug}">${d.label}</a>`)}${!isCompany(env) && html`<a href="/evaluations">Evaluations</a>`}</nav></header>
<main id="main">
${main}
</main>
<footer class="site"><p>Skill content is third-party and untrusted: your MCP host decides what to load.</p></footer>
</body>
</html>
`;
  return new Response(page.value, {
    headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": beacon ? BEACON_CSP : CSP, "x-content-type-options": "nosniff" },
  });
}

// Text label, not colour alone. "Unverified" means scanned, not guaranteed (spec §3).
export function statusLabel(row: SkillRow): string {
  return row.status === "verified" ? "Verified" : "Unverified — scanned, not guaranteed";
}

export function statusBadge(row: SkillRow): SafeHtml {
  return html`<span class="badge ${row.status === "verified" ? "verified" : "unverified"}">${statusLabel(row)}</span>`;
}
