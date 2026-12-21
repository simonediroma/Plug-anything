import { IMPORTER_LOGIN } from "../catalog/provenance";
import { getScores, scoreCells, type Score } from "../catalog/scores";
import { getSkill, type SkillRow } from "../catalog/store";
import { EXPORTS_DOCS, exportPath, FORMAT_LABELS } from "../exports/routes";
import { FORMATS } from "../exports/index";
import { skillUri } from "../hub/search";
import { AppError } from "../lib/errors";
import type { Params } from "../lib/router";
import { html, type SafeHtml } from "./html";
import { cachedPage, htmlPage, statusBadge } from "./layout";
import { SITE_NAME, skillPath, sourceCode } from "./seo";

// Only measured scores, one row per model and kind (CR-7), each with its tasks and their origin; no average.
// A table with a caption and header cells, so screen readers announce model and column for each value.
function scores(list: Score[]): SafeHtml | null {
  if (list.length === 0) return null;
  return html`<table class="scores">
<caption>Measured scores per model, with and without the skill (0–100) — no average across models</caption>
<thead><tr><th scope="col">Model</th><th scope="col">Kind</th><th scope="col">With the skill</th><th scope="col">Without</th><th scope="col">Tasks</th><th scope="col">Skill use</th><th scope="col">Tokens</th></tr></thead>
<tbody>
${list.map((s) => {
  const c = scoreCells(s);
  return html`<tr><th scope="row"><code>${c.model}</code></th>
<td>${c.kind}</td>
<td>${c.with}</td>
<td>${c.without}</td>
<td>${c.tasks}</td>
<td>${c.skillUse}</td>
<td>${c.tokens}</td></tr>
`;
})}</tbody>
</table>`;
}

// A GitHub App's bot account (the M13 importer) has its page under /apps/<slug>.
function accountUrl(login: string): string {
  return login === IMPORTER_LOGIN ? `https://github.com/apps/${login.slice(0, -"[bot]".length)}` : `https://github.com/${login}`;
}

function provenance(row: SkillRow): SafeHtml {
  // Validated at ingest (parseProvenance); links still only for http(s).
  const sources = (JSON.parse(row.source_urls) as string[]).filter((u) => /^https?:\/\//.test(u));
  return html`<dl class="provenance">
<dt>License</dt><dd>${row.license ?? "none"}</dd>
<dt>Submitted on behalf of</dt><dd><a href="${accountUrl(row.on_behalf_of)}">@${row.on_behalf_of}</a></dd>
${row.created_by_agent && html`<dt>Written by agent</dt><dd>${row.created_by_agent}</dd>`}
${
  row.origin_repo &&
  row.origin_commit &&
  html`<dt>Original source</dt><dd><a href="https://github.com/${row.origin_repo}/tree/${row.origin_commit}">${row.origin_repo}</a> at <code>${row.origin_commit.slice(0, 7)}</code></dd>`
}
${sources.length > 0 && html`<dt>Sources</dt><dd><ul>${sources.map((u) => html`<li><a href="${u}" rel="nofollow">${u}</a></li>`)}</ul></dd>`}
</dl>`;
}

export function skillPageHandler(_request: Request, env: Env, params: Params): Promise<Response> {
  const id = params.id!;
  return cachedPage(env, `/skills/${encodeURIComponent(id)}`, async () => {
    const row = await getSkill(env, id);
    if (!row) throw new AppError("not_found", `No skill with id ${JSON.stringify(id)}`, 404);
    const measured = (await getScores(env, [row.id])).get(row.id) ?? [];
    // Built as a string: the per-skill server is M2's, mounted at /s/<id>/mcp.
    const serverUrl = `${env.APP_URL}/s/${row.id}/mcp`;
    const main = html`<p><a href="/">← All skills</a></p>
<h1>${row.name}</h1>
<p class="lead">${row.description}</p>
<p class="meta">${statusBadge(row)} <code>${row.id}</code></p>
${scores(measured)}
<h2>Load it over MCP</h2>
<p>MCP server (Streamable HTTP, SEP-2640): <code>${serverUrl}</code></p>
<p>Skill URI: <code>${skillUri(row.id)}</code></p>
<p>Install in Claude Code:</p>
<pre><code>claude mcp add --transport http ${row.name} ${serverUrl}</code></pre>
<p>Other hosts: add a remote MCP server with the URL above, or install the hub at <code>${env.APP_URL}/mcp</code> to search all skills.</p>
<h2>Use it in other tools</h2>
<p>Download the skill in a host's own rule format (generated from this version, links resolved; not tested separately). <a href="${EXPORTS_DOCS}">Where each file goes</a>.</p>
<ul class="exports">${FORMATS.map((f) => html`<li><a href="${exportPath(row.id, f)}" download>${FORMAT_LABELS[f]}</a></li>`)}</ul>
<h2>License and provenance</h2>
${provenance(row)}`;
    return htmlPage(
      env,
      {
        title: `${row.name} — ${SITE_NAME}`,
        description: row.description,
        path: skillPath(row.id),
        jsonLd: { "@context": "https://schema.org", ...sourceCode(env, row) },
      },
      main,
    );
  });
}
