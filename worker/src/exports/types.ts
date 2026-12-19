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

export type Export = { path: string; contentType: string; text: string; warnings: string[] };

// Everything a format needs, already prepared once (links rewritten, note written).
export type Prepared = { source: ExportSource; body: string; note: string; warnings: string[] };

// YAML double-quoted scalar on one line (JSON strings are valid YAML).
export const yamlString = (s: string) => JSON.stringify(s.replace(/\s+/g, " ").trim());

// Warnings as Markdown comments, one per line, where the format allows comments (Cursor, Copilot). `--` is broken
// up so a manifest path can never close the comment early.
export const warningComments = (warnings: string[]) =>
  warnings.map((w) => `<!-- warning: ${w.replaceAll("--", "- -")} -->\n`).join("");
