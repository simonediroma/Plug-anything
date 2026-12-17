// PR report: one block per skill in the job log and, in Actions, the job summary.
// Every line starts with a fixed prefix, so untrusted text never begins a workflow command.
import { appendFileSync } from "node:fs";
import { oneLine } from "./plagiarism";

export type SkillReport = { dir: string; errors: string[]; warnings: string[]; notes: string[] };

export function reportLines(r: SkillReport): string[] {
  return [
    `${r.errors.length ? "✗" : "✓"} ${oneLine(r.dir)}`,
    ...r.errors.map((e) => `  - ${oneLine(e, 400)}`),
    ...r.warnings.map((w) => `  ! ${oneLine(w, 400)}`),
    ...r.notes.map((n) => `  · ${oneLine(n, 400)}`),
  ];
}

// Fenced so skill-derived text renders as plain text; backticks cannot close the fence.
export function writeSummary(title: string, lines: string[]): void {
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (!file) return;
  const body = lines.map((l) => l.replace(/`/g, "'")).join("\n");
  appendFileSync(file, `### ${title}\n\n\`\`\`text\n${body}\n\`\`\`\n\n`);
}
