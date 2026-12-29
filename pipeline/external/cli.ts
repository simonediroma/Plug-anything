// Usage: npm run discover
// Rewrites config/external-skills.json from the finders and queries in pipeline/external/config.json. Review the diff:
// put anything that is not a marketing skill under "exclude" (identifier or owner/repo → reason) and run it again.
import { readFileSync, writeFileSync } from "node:fs";
import { discover, type Config } from "./discover";

const config = JSON.parse(readFileSync("pipeline/external/config.json", "utf8")) as Config;
const { skills, skipped, errors } = await discover(config, fetch);
for (const s of skipped) console.log(`skipped ${s.identifier}: ${s.reason}`);
for (const e of errors) console.error(`finder error: ${e}`);
if (skills.length === 0) {
  console.error("No skill found: config/external-skills.json left unchanged");
  process.exit(1);
}
writeFileSync("config/external-skills.json", `${JSON.stringify(skills, null, 2)}\n`);
console.log(`${skills.length} skills listed in config/external-skills.json`);
for (const s of skills) console.log(`- ${s.id} [${s.license ?? "no license detected"}] ${s.files.length} file(s): ${s.description.slice(0, 110).replace(/\s+/g, " ")}`);
