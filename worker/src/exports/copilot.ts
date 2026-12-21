import type { Export, Prepared } from "./types";
import { sizeWarning, warningComments, yamlString } from "./types";

// GitHub Copilot path-specific instructions, `.github/instructions/<name>.instructions.md`, checked 2026-12-19:
//   https://docs.github.com/en/copilot/customizing-copilot/adding-custom-instructions-for-github-copilot
//   https://code.visualstudio.com/docs/agents/reference/custom-instructions-reference
// Optional `name` and `description` (VS Code). No `applyTo`: with no pattern the file is never applied to every file
// automatically; the user attaches it (or the host picks it by description). No size limit is documented: the same
// soft limit as Cursor (RULE_SOFT_LIMIT, as the M15 prompt asks) only adds a warning.
export function copilot({ source, body, note, warnings }: Prepared): Export {
  const text = `---\nname: ${yamlString(source.name)}\ndescription: ${yamlString(source.description)}\n---\n<!-- ${note} -->\n${warningComments(warnings)}\n${body}`;
  const path = `.github/instructions/${source.name}.instructions.md`;
  return {
    path,
    filename: `${source.name}.instructions.md`,
    contentType: "text/markdown; charset=utf-8",
    text,
    warnings: [...warnings, ...sizeWarning("copilot", text)],
  };
}
