import type { Export, Prepared } from "./types";
import { sizeWarning, warningComments, yamlString } from "./types";

// Cursor project rule, `.cursor/rules/<name>.mdc`, type "Apply Intelligently": frontmatter `description` and
// `alwaysApply: false`, no `globs`; the agent loads the rule when the description matches the task.
// Checked 2026-12-19 against https://cursor.com/docs/context/rules (docs.cursor.com redirects there): project rules
// must be `.mdc`; Cursor advises keeping a rule under 500 lines (our soft limit is RULE_SOFT_LIMIT characters).
// Never `alwaysApply: true`: a third-party skill must not be injected into every request (M15 DDR).
export function cursor({ source, body, note, warnings }: Prepared): Export {
  const text = `---\ndescription: ${yamlString(source.description)}\nalwaysApply: false\n---\n<!-- ${note} -->\n${warningComments(warnings)}\n${body}`;
  const path = `.cursor/rules/${source.name}.mdc`;
  return { path, filename: `${source.name}.mdc`, contentType: "text/markdown; charset=utf-8", text, warnings: [...warnings, ...sizeWarning("cursor", text)] };
}
