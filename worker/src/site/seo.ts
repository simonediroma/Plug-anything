import type { SkillRow } from "../catalog/store";
import { DOCS } from "./docs";
import { escapeHtml, html, raw, type SafeHtml } from "./html";
import { cachedPage } from "./layout";

export const SITE_NAME = "Plug-Anything";
const MAX_META_DESCRIPTION = 160;

export type Seo = { title: string; description: string; path: string; jsonLd: object; noindex?: boolean };

export function skillPath(id: string): string {
  return `/skills/${id}`;
}

// Every HTML page has a Markdown twin at `<url>.md`; the home page's is /index.md.
export function twinPath(path: string): string {
  return path === "/" ? "/index.md" : `${path}.md`;
}

// schema.org SoftwareSourceCode for one skill (no @context: callers add it at the top level).
export function sourceCode(env: Env, row: SkillRow): object {
  return {
    "@type": "SoftwareSourceCode",
    name: row.name,
    description: row.description,
    url: env.APP_URL + skillPath(row.id),
    ...(row.license ? { license: `https://spdx.org/licenses/${row.license}.html` } : {}),
    ...(row.origin_repo ? { codeRepository: `https://github.com/${row.origin_repo}` } : {}),
  };
}

// JSON inside <script>: `<` is escaped so skill text can never close the block.
function jsonLdScript(data: object): SafeHtml {
  return raw(`<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`);
}

function clip(text: string): string {
  return text.length <= MAX_META_DESCRIPTION ? text : `${text.slice(0, MAX_META_DESCRIPTION - 1)}…`;
}

export function seoHead(env: Env, seo: Seo): SafeHtml {
  const url = env.APP_URL + seo.path;
  const description = clip(seo.description);
  return html`<title>${seo.title}</title>
<meta name="description" content="${description}">
${seo.noindex && html`<meta name="robots" content="noindex">`}
<link rel="canonical" href="${url}">
<link rel="alternate" type="text/markdown" href="${twinPath(seo.path)}">
<link rel="ai-catalog" type="application/ai-catalog+json" href="/.well-known/ai-catalog.json">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:title" content="${seo.title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${url}">
${jsonLdScript(seo.jsonLd)}`;
}

const SITEMAP_LIMIT = 50_000; // sitemaps.org maximum per file

export function sitemapHandler(_request: Request, env: Env): Promise<Response> {
  return cachedPage(env, "/sitemap.xml", async () => {
    const { results } = await env.DB.prepare("SELECT id, updated_at FROM skills ORDER BY id LIMIT ?")
      .bind(SITEMAP_LIMIT - 2 - DOCS.length)
      .all<Pick<SkillRow, "id" | "updated_at">>();
    const urls = [
      `<url><loc>${escapeHtml(`${env.APP_URL}/`)}</loc></url>`,
      `<url><loc>${escapeHtml(`${env.APP_URL}/evaluations`)}</loc></url>`,
      ...DOCS.map((d) => `<url><loc>${escapeHtml(`${env.APP_URL}/docs/${d.slug}`)}</loc></url>`),
      ...results.map(
        (r) => `<url><loc>${escapeHtml(env.APP_URL + skillPath(r.id))}</loc><lastmod>${escapeHtml(r.updated_at.slice(0, 10))}</lastmod></url>`,
      ),
    ];
    const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
    return new Response(body, { headers: { "content-type": "application/xml; charset=utf-8" } });
  });
}

export function robotsHandler(_request: Request, env: Env): Response {
  const body = `User-agent: *\nAllow: /\nDisallow: /admin/\n\nAgentmap: ${env.APP_URL}/.well-known/ai-catalog.json\nSitemap: ${env.APP_URL}/sitemap.xml\n`;
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
