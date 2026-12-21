import { mdText } from "../site/markdown-twin";
import type { Export, Prepared } from "./types";

// AGENTS.md (https://agents.md/, checked 2026-12-19): plain Markdown at the repository root, any headings, no required
// fields. The export is one entry to paste into it: an index that points to the skill instead of copying its body
// (as in the prototype's t_agents_md), so the repository-wide file stays short. The description is untrusted: escaped
// like the Markdown twin, so it adds no links, headings or HTML. The body is not included, so its link warnings
// do not apply. The download has its own name, so it never lands on the user's own AGENTS.md.
export function agentsMd({ source, note }: Prepared): Export {
  const description = mdText(source.description);
  const text = `## ${source.name}\n\n${description}\n\n${note}\n\nFull skill: ${source.skillUrl}\n`;
  return { path: "AGENTS.md", filename: `${source.name}.agents.md`, contentType: "text/markdown; charset=utf-8", text, warnings: [] };
}
