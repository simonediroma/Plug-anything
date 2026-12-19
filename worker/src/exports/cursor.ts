import type { Export, Prepared } from "./types";
import { warningComments, yamlString } from "./types";

// Cursor project rule, `.cursor/rules/<name>.mdc`: frontmatter `description`, `globs`, `alwaysApply`; a rule with a
// description and no globs is "Agent Requested" (the agent loads it when the description matches).
// Shape from the archived prototype (docs/archive/translator-v2/pluganything.py, t_cursor), NOT re-verified: on
// 2026-12-19 docs.cursor.com/context/rules redirected to another host. Re-check before relying on it (spec §10).
// Never `alwaysApply: true`: a third-party skill must not be injected into every request (M15 DDR).
export const CURSOR_SOFT_LIMIT = 6000; // prototype's suggested size for one rule, characters

export function cursor({ source, body, note, warnings }: Prepared): Export {
  const text = `---\ndescription: ${yamlString(source.description)}\nalwaysApply: false\n---\n<!-- ${note} -->\n${warningComments(warnings)}\n${body}`;
  const extra = text.length > CURSOR_SOFT_LIMIT
    ? [`cursor: ${text.length} characters, over the ${CURSOR_SOFT_LIMIT} suggested for one rule; consider moving long sections to separate files`]
    : [];
  return { path: `.cursor/rules/${source.name}.mdc`, contentType: "text/markdown; charset=utf-8", text, warnings: [...warnings, ...extra] };
}
