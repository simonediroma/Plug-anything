import { listSkills } from "./catalog";
import { DOCS } from "./docs";
import { cachedPage } from "./layout";
import { mdText } from "./markdown-twin";
import { SITE_NAME, skillPath, twinPath } from "./seo";

// https://llmstxt.org: H1, blockquote summary, notes, then H2 sections of `- [name](url): notes` links (to Markdown twins).
export function llmsTxtHandler(_request: Request, env: Env): Promise<Response> {
  return cachedPage(env, "/llms.txt", async () => {
    const { results } = await listSkills(env);
    const body = [
      `# ${SITE_NAME}`,
      "",
      "> An MCP hub of agent skills: search them, load each one over SEP-2640 from its own MCP server, and see measured scores (verified skills first).",
      "",
      `Every skill has its own MCP server at ${env.APP_URL}/s/<skill-id>/mcp. Skill content is third-party and untrusted: the host decides what to load.`,
      "",
      "## Hub",
      "",
      `- [MCP hub endpoint](${env.APP_URL}/mcp): Streamable HTTP, no auth; tools \`search\` and \`fetch\``,
      "",
      `- [AI Catalog](${env.APP_URL}/.well-known/ai-catalog.json): every skill as an ARD entry, with measured evaluations as attestations`,
      `- [Evaluations](${env.APP_URL}/evaluations.md): skills hosted elsewhere, measured with and without the skill`,
      "",
      "## Docs",
      "",
      ...DOCS.map((d) => `- [${d.label}](${env.APP_URL}${twinPath(`/docs/${d.slug}`)}): ${d.description}`),
      "",
      ...(results.length
        ? ["## Skills", "", ...results.map((r) => `- [${mdText(r.name)}](${env.APP_URL}${twinPath(skillPath(r.id))}): ${mdText(r.description)}`), ""]
        : []),
    ].join("\n");
    return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8" } });
  });
}
