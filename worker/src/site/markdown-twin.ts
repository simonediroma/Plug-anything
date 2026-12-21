import { getScores, scoreCells, type Score } from "../catalog/scores";
import { getSkill, type SkillRow } from "../catalog/store";
import { FORMATS } from "../exports/index";
import { EXPORTS_DOCS, exportPath, FORMAT_LABELS } from "../exports/routes";
import { skillUri } from "../hub/search";
import { AppError } from "../lib/errors";
import type { Params } from "../lib/router";
import { CATALOG_DESCRIPTION, listSkills } from "./catalog";
import { cachedPage, statusLabel } from "./layout";
import { skillPath } from "./seo";

export function markdownResponse(md: string): Response {
  return new Response(md, { headers: { "content-type": "text/markdown; charset=utf-8", "x-content-type-options": "nosniff" } });
}

// Skill-derived text on one line, with Markdown and HTML syntax escaped: it can't add headings, links or tags.
export function mdText(text: string): string {
  return text.replace(/\s+/g, " ").trim().replace(/[\\`*_[\]<>#|!]/g, "\\$&");
}

// URLs from validated provenance; characters that would end a Markdown link are percent-encoded.
function mdUrl(url: string): string {
  return url.replace(/[\s()<>[\]]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);
}

// Same table as the skill page (CR-7): one row per model and kind, no average. Model refs come from our config or a
// contributor's validated choice; they are still kept inside a code span with backticks and pipes removed.
function scores(list: Score[]): string[] {
  if (list.length === 0) return [];
  const rows = list.map((s) => {
    const c = scoreCells(s);
    return `| \`${c.model.replace(/[`|]/g, "")}\` | ${c.kind} | ${c.with} | ${c.without} | ${c.tasks} | ${c.skillUse} | ${c.tokens} |`;
  });
  return [
    "Measured scores per model, with and without the skill (0–100) — no average across models:",
    "",
    "| Model | Kind | With the skill | Without | Tasks | Skill use | Tokens |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...rows,
    "",
  ];
}

function provenance(row: SkillRow): string[] {
  const sources = (JSON.parse(row.source_urls) as string[]).filter((u) => /^https?:\/\//.test(u));
  return [
    `- License: ${mdText(row.license ?? "none")}`,
    `- Submitted on behalf of: [@${mdText(row.on_behalf_of)}](https://github.com/${mdUrl(row.on_behalf_of)})`,
    ...(row.created_by_agent ? [`- Written by agent: ${mdText(row.created_by_agent)}`] : []),
    ...(row.origin_repo && row.origin_commit
      ? [`- Original source: [${mdText(row.origin_repo)}](https://github.com/${mdUrl(row.origin_repo)}/tree/${mdUrl(row.origin_commit)}) at \`${row.origin_commit.slice(0, 7)}\``]
      : []),
    ...(sources.length ? ["- Sources:", ...sources.map((u) => `  - <${mdUrl(u)}>`)] : []),
  ];
}

// Same content as the skill page (skill-page.ts), as Markdown.
export function skillTwinHandler(_request: Request, env: Env, params: Params): Promise<Response> {
  const id = params.id!;
  return cachedPage(env, `/skills/${encodeURIComponent(id)}.md`, async () => {
    const row = await getSkill(env, id);
    if (!row) throw new AppError("not_found", `No skill with id ${JSON.stringify(id)}`, 404);
    const measured = (await getScores(env, [row.id])).get(row.id) ?? [];
    const serverUrl = `${env.APP_URL}/s/${row.id}/mcp`;
    const lines = [
      `# ${mdText(row.name)}`,
      "",
      mdText(row.description),
      "",
      `${statusLabel(row)} · \`${row.id}\``,
      "",
      ...scores(measured),
      "## Load it over MCP",
      "",
      `MCP server (Streamable HTTP, SEP-2640): \`${serverUrl}\``,
      "",
      `Skill URI: \`${skillUri(row.id)}\``,
      "",
      "Install in Claude Code:",
      "",
      "```bash",
      `claude mcp add --transport http ${row.name} ${serverUrl}`,
      "```",
      "",
      `Other hosts: add a remote MCP server with the URL above, or install the hub at \`${env.APP_URL}/mcp\` to search all skills.`,
      "",
      "## Use it in other tools",
      "",
      `Download the skill in a host's own rule format ([where each file goes](${EXPORTS_DOCS})):`,
      "",
      ...FORMATS.map((f) => `- [${FORMAT_LABELS[f]}](${env.APP_URL}${exportPath(row.id, f)})`),
      "",
      "## License and provenance",
      "",
      ...provenance(row),
      "",
    ];
    return markdownResponse(lines.join("\n"));
  });
}

// Same content as the catalog page without a query (catalog.ts), as Markdown.
export function catalogTwinHandler(_request: Request, env: Env): Promise<Response> {
  return cachedPage(env, "/index.md", async () => {
    const { results } = await listSkills(env);
    const items = results.map(
      (r) => `- [${mdText(r.name)}](${skillPath(r.id)}): ${mdText(r.description)} — ${statusLabel(r)} · \`${r.id}\`${r.license ? ` · ${mdText(r.license)}` : ""}`,
    );
    const md = ["# Agent skills catalog", "", CATALOG_DESCRIPTION, "", ...(items.length ? items : ["No skills found."]), ""].join("\n");
    return markdownResponse(md);
  });
}
