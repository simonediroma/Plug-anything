// One stored skill version, as an export reads it. Everything comes from the manifest stored at ingest.
export type ExportSource = {
  id: string;
  name: string;
  description: string;
  version: string; // "sha256:<hex>" digest of the version
  skillMd: string;
  files: ReadonlySet<string>; // manifest paths of this version
  fileBase: string | null; // absolute URL prefix where this version's files are served, or null if they are not
  skillUrl: string; // the skill's page
};

// `code` is fixed text (safe for a header); `message` may quote skill text (only inside the exported file).
export type ExportWarning = { code: "link_not_in_manifest" | "no_file_url" | "size_over_limit"; message: string };

// `path` is where the host reads the file; `filename` is the download's name.
export type Export = { path: string; filename: string; contentType: string; text: string; warnings: ExportWarning[] };

// Everything a format needs, already prepared once (links rewritten, note written).
export type Prepared = { source: ExportSource; body: string; note: string; warnings: ExportWarning[] };

// YAML double-quoted scalar on one line (JSON strings are valid YAML).
export const yamlString = (s: string) => JSON.stringify(s.replace(/\s+/g, " ").trim());

// Warnings as Markdown comments, one per line, where the format allows comments (Cursor, Copilot). Every `--` is
// broken up (`--->` included), so a manifest path can never close the comment early.
export const warningComments = (warnings: ExportWarning[]) =>
  warnings.map((w) => `<!-- warning: ${w.message.replace(/-(?=-)/g, "- ")} -->\n`).join("");

// Soft size limit of one rule file (Cursor, Copilot): the archived prototype's 6000 characters. Over it, a warning;
// content is never cut.
export const RULE_SOFT_LIMIT = 6000;
export function sizeWarning(format: string, text: string): ExportWarning[] {
  return text.length > RULE_SOFT_LIMIT
    ? [{ code: "size_over_limit", message: `${format}: ${text.length} characters, over the ${RULE_SOFT_LIMIT} suggested for one rule; consider moving long sections to separate files` }]
    : [];
}
