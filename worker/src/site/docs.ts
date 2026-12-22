/// <reference path="./md-modules.d.ts" />
import connect from "../../../docs/site/connect.md";
import company from "../../../docs/site/company.md";
import contribute from "../../../docs/site/contribute.md";
import extensions from "../../../docs/site/extensions.md";
import { AppError } from "../lib/errors";
import type { Params } from "../lib/router";
import { escapeHtml, raw, type SafeHtml } from "./html";
import { cachedPage, htmlPage } from "./layout";
import { markdownResponse } from "./markdown-twin";
import { SITE_NAME } from "./seo";

// Our own docs (trusted content). `{{APP_URL}}` is replaced with this deployment's URL.
export const DOCS = [
  { slug: "connect", label: "Connect", md: connect, description: "Connect an agent to the Plug-Anything MCP hub, search skills and load them over SEP-2640." },
  { slug: "extensions", label: "Extensions", md: extensions, description: "The io.pluganything/* extensions, declared as proposals on top of existing standards." },
  { slug: "contribute", label: "Contribute", md: contribute, description: "Submit a skill as a pull request: format, licenses, measured tests, MCP Registry." },
  { slug: "company", label: "Company", md: company, description: "Run your own private Plug-Anything instance for your company's agents: skills, MCP servers, scores on your models." },
] as const;

type Doc = (typeof DOCS)[number];

function findDoc(params: Params): Doc {
  const doc = DOCS.find((d) => d.slug === params.page);
  if (!doc) throw new AppError("not_found", `No doc ${JSON.stringify(params.page)}`, 404);
  return doc;
}

function source(env: Env, doc: Doc): string {
  return doc.md.replaceAll("{{APP_URL}}", env.APP_URL);
}

const SAFE_HREF = /^(\/|#|https?:\/\/)/;

function slugify(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

// Inline: `code`, [text](href) (only relative or http(s) hrefs), **strong**, *em*. Text is escaped first.
function inline(text: string): string {
  return text
    .split(/(`[^`]+`)/)
    .map((part, i) =>
      i % 2
        ? `<code>${escapeHtml(part.slice(1, -1))}</code>`
        : escapeHtml(part)
            .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, href: string) => (SAFE_HREF.test(href) ? `<a href="${href}">${label}</a>` : label))
            .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
            .replace(/\*(.+?)\*/g, "<em>$1</em>"),
    )
    .join("");
}

function cells(line: string): string[] {
  return line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
}

// The Markdown subset our docs use: headings, paragraphs, lists, fenced code, tables. Not for skill content.
export function renderMarkdown(md: string): SafeHtml {
  const lines = md.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; ) {
    const line = lines[i]!;
    const take = (re: RegExp) => {
      const block: string[] = [];
      while (i < lines.length && re.test(lines[i]!)) block.push(lines[i++]!);
      return block;
    };
    const heading = /^(#{1,6}) (.+)$/.exec(line);
    if (!line.trim()) i++;
    else if (line.startsWith("```")) {
      const end = lines.indexOf("```", i + 1);
      const stop = end === -1 ? lines.length : end;
      out.push(`<pre><code>${escapeHtml(lines.slice(i + 1, stop).join("\n"))}</code></pre>`);
      i = stop + 1;
    } else if (heading) {
      const n = heading[1]!.length;
      out.push(`<h${n} id="${slugify(heading[2]!)}">${inline(heading[2]!)}</h${n}>`);
      i++;
    } else if (/^- /.test(line)) out.push(`<ul>${take(/^- /).map((l) => `<li>${inline(l.slice(2))}</li>`).join("")}</ul>`);
    else if (/^\d+\. /.test(line)) out.push(`<ol>${take(/^\d+\. /).map((l) => `<li>${inline(l.replace(/^\d+\. /, ""))}</li>`).join("")}</ol>`);
    else if (line.startsWith("|")) {
      const [head, , ...body] = take(/^\|/);
      const row = (l: string, tag: string) => `<tr>${cells(l).map((c) => `<${tag}>${inline(c)}</${tag}>`).join("")}</tr>`;
      out.push(`<table><thead>${row(head!, "th")}</thead><tbody>${body.map((l) => row(l, "td")).join("")}</tbody></table>`);
    } else out.push(`<p>${inline(take(/^(?!#{1,6} |- |\d+\. |```|\||\s*$)/).join("\n"))}</p>`);
  }
  return raw(out.join("\n"));
}

export function docPageHandler(_request: Request, env: Env, params: Params): Promise<Response> {
  const doc = findDoc(params);
  return cachedPage(env, `/docs/${doc.slug}`, async () => {
    const md = source(env, doc);
    const title = /^# (.+)$/m.exec(md)?.[1] ?? doc.label;
    return htmlPage(
      env,
      {
        title: `${title} — ${SITE_NAME}`,
        description: doc.description,
        path: `/docs/${doc.slug}`,
        jsonLd: { "@context": "https://schema.org", "@type": "TechArticle", headline: title, description: doc.description, url: `${env.APP_URL}/docs/${doc.slug}` },
      },
      renderMarkdown(md),
    );
  });
}

export function docTwinHandler(_request: Request, env: Env, params: Params): Response {
  return markdownResponse(source(env, findDoc(params)));
}
