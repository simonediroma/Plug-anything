// Usage: npm run pipeline -- [--author <github-login>] [--sources] <skill folder>...
//        npm run pipeline -- --suites <base commit>
// --sources also checks the skill for plagiarism against the URLs cited in PROVENANCE.json.
// --suites checks benchmarks/ (M17) against the PR's base commit: format, approval, approved versions unchanged.
// Exits 1 if any skill fails; each failure is printed with its reasons.
import { execFileSync } from "node:child_process";
import { checkSkill, checkSuites, hasScripts } from "./checks";
import { checkCitedSources, plagiarismTargets, readSkillText } from "./plagiarism";
import { reportLines, writeSummary, type SkillReport } from "./report";

// Suite files of the base commit, read with git (data only, never executed).
function gitShow(base: string, path: string): string | null {
  try {
    return execFileSync("git", ["show", `${base}:${path}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return null;
  }
}

async function suites(base: string): Promise<void> {
  if (!/^[0-9a-f]{7,40}$/.test(base)) throw new Error("--suites needs the base commit sha");
  const removed = execFileSync("git", ["diff", "--name-only", "--diff-filter=D", base, "HEAD", "--", "benchmarks/"], { encoding: "utf8" })
    .split("\n")
    .filter((p) => p.endsWith("/suite.json"));
  const errors = await checkSuites(process.cwd(), (p) => gitShow(base, p), removed);
  const lines = errors.length ? errors.map((e) => `✗ ${e}`) : ["✓ benchmark suites"];
  for (const l of lines) console.log(l);
  writeSummary("Benchmark suites", lines);
  if (errors.length) process.exit(1);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args[0] === "--suites") return suites(args[1] ?? "");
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
