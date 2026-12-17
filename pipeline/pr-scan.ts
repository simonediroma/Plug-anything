// Usage: npx tsx pipeline/pr-scan.ts --out <dir> <skill folder>...
// Secret-using checks, run by pr-scan.yml with base-branch code on the PR's skill folders (data only):
// skill-scanner with the LLM layer (SKILL_SCANNER_LLM_API_KEY), plagiarism against cited sources (repeated
// here because pr-checks runs PR code, which a hostile PR can edit) and the web plagiarism check
// (BRAVE_SEARCH_API_KEY, optional). Writes <out>/scan.sarif for Code Scanning. Exits 1 on any failure.
// Run it from the folder that holds the PR's skills/ tree, so SARIF paths match the repo.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkCitedSources, plagiarismTargets, readSkillText } from "./plagiarism";
import { reportLines, writeSummary, type SkillReport } from "./report";
import { mergeSarif, runScan } from "./scan";
import { checkWeb } from "./websearch";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const outAt = args.indexOf("--out");
  const out = outAt >= 0 ? args[outAt + 1] : undefined;
  const dirs = args.filter((_, i) => i !== outAt && i !== outAt + 1);
  if (!out || dirs.length === 0) throw new Error("Usage: npx tsx pipeline/pr-scan.ts --out <dir> <skill folder>...");

  const env = process.env;
  const ignorePrefixes = [env.APP_URL ? `${env.APP_URL.replace(/\/$/, "")}/` : "", env.GITHUB_REPOSITORY ? `https://github.com/${env.GITHUB_REPOSITORY}/` : ""];
  let failed = 0;
  let tokens = 0;
  let queries = 0;
  const lines: string[] = [];
  for (const [i, dir] of dirs.entries()) {
    const r: SkillReport = { dir, errors: [], warnings: [], notes: [] };
    if (!env.SKILL_SCANNER_LLM_API_KEY) {
      r.errors.push("scan: not run, the ANTHROPIC_API_KEY secret is not set (the LLM layer is required)");
    } else {
      const scan = runScan(dir, { llm: true, jsonPath: join(out, `${i}.json`), sarifPath: join(out, `${i}.sarif`) });
      tokens += scan.tokens;
      (scan.status === "pass" ? r.notes : r.errors).push(...scan.lines.map((l) => `scan: ${l}`));
    }
    const targets = plagiarismTargets(dir);
    if (!targets) r.errors.push("PROVENANCE.json missing or invalid");
    else {
      const text = readSkillText(dir);
      const cited = await checkCitedSources(text, targets.sources);
      r.errors.push(...cited.errors);
      r.warnings.push(...cited.warnings);
      const web = await checkWeb(text, {
        key: env.BRAVE_SEARCH_API_KEY,
        cited: targets.sources,
        ignorePrefixes: [...targets.ignorePrefixes, ...ignorePrefixes],
      });
      queries += web.queries;
      r.errors.push(...web.errors);
      r.warnings.push(...web.warnings);
      r.notes.push(...web.notices);
    }
    if (r.errors.length) failed++;
    lines.push(...reportLines(r));
  }
  const sarif = mergeSarif(
    dirs.flatMap((_, i) => {
      try {
        return [JSON.parse(readFileSync(join(out, `${i}.sarif`), "utf8"))];
      } catch {
        return [];
      }
    }),
  );
  if (sarif) writeFileSync(join(out, "scan.sarif"), JSON.stringify(sarif));
  lines.push(`LLM tokens: ${tokens} (${env.SKILL_SCANNER_LLM_MODEL ?? "default model"}) · Brave queries: ${queries}`);
  for (const l of lines) console.log(l);
  writeSummary("Skill scan (injection, scripts, web plagiarism)", lines);
  if (failed) process.exit(1);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
