import type { SkillRow } from "../catalog/store";
import { MAX_QUERY_CHARS, searchSkills } from "../hub/search";
import { enforceRateLimit } from "../lib/ratelimit";
import { html } from "./html";
import { cachedPage, htmlPage, statusBadge } from "./layout";
import { SITE_NAME, skillPath, sourceCode } from "./seo";

const SEARCH_RATE_LIMIT_PER_MINUTE = 30;
export const CATALOG_DESCRIPTION = "Find agent skills, load them over MCP (SEP-2640) and see measured scores: verified skills first.";
const LIST_LIMIT = 200;

export function listSkills(env: Env): Promise<D1Result<SkillRow>> {
  return env.DB.prepare("SELECT * FROM skills ORDER BY status = 'verified' DESC, name, id LIMIT ?").bind(LIST_LIMIT).all<SkillRow>();
}

// Same search and ranking as the hub's `search` tool, then the D1 rows in that order.
async function searchRows(request: Request, env: Env, query: string): Promise<SkillRow[]> {
  // Only cache misses get here: each one costs an embedding.
  await enforceRateLimit(env.CACHE, `site-search:${request.headers.get("cf-connecting-ip") ?? "unknown"}`, SEARCH_RATE_LIMIT_PER_MINUTE);
  const { results } = await searchSkills(env, { query, maxTokenBudget: Number.MAX_SAFE_INTEGER });
  if (results.length === 0) return [];
  const { results: rows } = await env.DB.prepare(`SELECT * FROM skills WHERE id IN (${results.map(() => "?").join(", ")})`)
    .bind(...results.map((r) => r.id))
    .all<SkillRow>();
  const byId = new Map(rows.map((r) => [r.id, r]));
  return results.flatMap((r) => byId.get(r.id) ?? []);
}

export function catalogHandler(request: Request, env: Env): Promise<Response> {
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, MAX_QUERY_CHARS);
  return cachedPage(env, q ? `/?q=${encodeURIComponent(q)}` : "/", async () => {
    const rows = q ? await searchRows(request, env, q) : (await listSkills(env)).results;
    const title = q ? `Skills for “${q}” — ${SITE_NAME}` : `${SITE_NAME} — agent skills catalog`;
    const main = html`<h1>${q ? html`Skills for “${q}”` : "Agent skills catalog"}</h1>
<form class="search" action="/" method="get" role="search">
<label for="q">Search skills</label>
<input id="q" name="q" type="search" value="${q}" maxlength="${MAX_QUERY_CHARS}" placeholder="What does your agent need to do?">
<button type="submit">Search</button>
</form>
${
  rows.length
    ? html`<ul class="skills">${rows.map(
        (r) => html`<li><h2><a href="${skillPath(r.id)}">${r.name}</a></h2>
<p>${r.description}</p>
<p class="meta">${statusBadge(r)} <code>${r.id}</code>${r.license && html` · ${r.license}`}</p></li>`,
      )}</ul>`
    : html`<p>No skills found.</p>`
}`;
    return htmlPage(
      env,
      {
        title,
        description: CATALOG_DESCRIPTION,
        path: "/",
        noindex: Boolean(q),
        jsonLd: {
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: `${SITE_NAME} skill catalog`,
          itemListElement: rows.map((r, i) => ({ "@type": "ListItem", position: i + 1, item: sourceCode(env, r) })),
        },
      },
      main,
    );
  });
}
