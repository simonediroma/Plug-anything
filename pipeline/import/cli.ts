// Usage: npm run import -- --out <dir>   (env: REPO=owner/name of this repository, GH_TOKEN read-only, optional)
// Plans the weekly curated import, writes the imported folders under skills/imported/ in the working tree,
// and writes <dir>/batches.json (skill folders per PR) and <dir>/pr-<n>.md (PR bodies) for import.yml.
// Never commits, pushes or opens PRs itself: that step holds the App token, this one does not.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { github } from "./github";
import { planImport, prBody, readCatalog, summary, writePlan } from "./importer";
import { prechecks } from "./prechecks";
import { parseSources } from "./sources";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const out = args[args.indexOf("--out") + 1];
  if (args.indexOf("--out") < 0 || !out) throw new Error("Usage: npm run import -- --out <dir>");
  const self = process.env.REPO;
  if (!self) throw new Error("REPO (owner/name of this repository) is not set");

  const sources = parseSources(JSON.parse(readFileSync("pipeline/import/sources.json", "utf8")));
  const gh = github(fetch, { self, token: process.env.GH_TOKEN || undefined });
  const plan = await planImport({ sources, gh, catalog: await readCatalog(".", gh), now: new Date(), precheck: prechecks() });
  writePlan(".", plan);

  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "batches.json"), JSON.stringify(plan.batches));
  plan.batches.forEach((_, i) => writeFileSync(join(out, `pr-${i + 1}.md`), prBody(plan, i)));
  const text = summary(plan);
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
