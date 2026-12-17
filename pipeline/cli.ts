// Usage: npm run pipeline -- [--author <github-login>] [--sources] <skill folder>...
// --sources also checks the skill for plagiarism against the URLs cited in PROVENANCE.json.
// Exits 1 if any skill fails; each failure is printed with its reasons.
import { checkSkill, hasScripts } from "./checks";
import { checkCitedSources, plagiarismTargets, readSkillText } from "./plagiarism";
import { reportLines, writeSummary, type SkillReport } from "./report";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let author: string | undefined;
  let sources = false;
  const dirs: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--author") author = args[++i];
    else if (args[i] === "--sources") sources = true;
    else dirs.push(args[i]!);
  }
  if (dirs.length === 0) throw new Error("Usage: npm run pipeline -- [--author <github-login>] [--sources] <skill folder>...");

  let failed = 0;
  const lines: string[] = [];
  for (const dir of dirs) {
    const r: SkillReport = { dir, errors: await checkSkill(dir, { author }), warnings: [], notes: [] };
    if (hasScripts(dir)) r.notes.push("contains scripts: hosts will ask for approval");
    const targets = sources ? plagiarismTargets(dir) : null;
    if (targets) {
      const cited = await checkCitedSources(readSkillText(dir), targets.sources);
      r.errors.push(...cited.errors);
      r.warnings.push(...cited.warnings);
    }
    if (r.errors.length) failed++;
    lines.push(...reportLines(r));
  }
  for (const l of lines) console.log(l);
  writeSummary("Skill checks", lines);
  if (failed) process.exit(1);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
