import type { Export, Prepared } from "./types";

// AGENTS.md (https://agents.md/, checked 2026-12-19): plain Markdown at the repository root, any headings, no required
// fields. The export is one entry to paste into it: an index that points to the skill instead of copying its body
// (as in the prototype's t_agents_md), so the repository-wide file stays short.
export function agentsMd({ source, note, warnings }: Prepared): Export {
  const description = source.description.replace(/\s+/g, " ").trim();
  const text = `## ${source.name}\n\n${description}\n\n${note}\n\nFull skill: ${source.skillUrl}\n`;
  return { path: "AGENTS.md", contentType: "text/markdown; charset=utf-8", text, warnings };
}
