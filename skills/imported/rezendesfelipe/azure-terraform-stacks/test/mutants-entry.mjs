// Mutation check of the rule of the change fix-stacks-auditor-guard-entrypoint: the hook ENTRY always decides, and unreadable input is not touched but
// is reported. Same style as plugins/azure-waf-review/skills/azure-waf-review/test/mutants-pr4.mjs and, like it, NOT a *.test.mjs file, so `npm test`
// never runs it: `node test/mutants-entry.mjs [id ...]` from this folder.
// Each mutant plants ONE defect in the entry or the library, runs the tests that must notice (this plugin's guard-entry.test.mjs and guard.test.mjs, and
// the repository scan test/hook-entries.test.mjs), prints which tests failed, and restores the source. A mutant that SURVIVES is listed with the
// SECOND, independent rule that still stops it, or it is a gap to fix. Never in CI; the source is restored even when interrupted.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SKILL = join(dirname(fileURLToPath(import.meta.url)), "..");
const PLUGIN = join(SKILL, "..", "..");
const REPO = join(PLUGIN, "..", "..");
const ENTRY = join(PLUGIN, "hooks", "stacks-auditor-guard.mjs");
const LIB = join(PLUGIN, "hooks", "guard-lib.mjs");
const TESTS = [join(SKILL, "test", "guard-entry.test.mjs"), join(SKILL, "test", "guard.test.mjs"), join(REPO, "test", "hook-entries.test.mjs")];

const CALL = 'import { main } from "./guard-lib.mjs";\n\nmain();\n';
const OLD_IMPORTS = 'import { resolve } from "node:path";\nimport { realpathSync } from "node:fs";\nimport { fileURLToPath } from "node:url";\nimport { main } from "./guard-lib.mjs";\n\n';

/** [id, what, file, from, to, second rule when it is expected to survive] */
export const MUTANTS = [
  ["M1", "the old condition (the line removed by this change) is back in the entry", ENTRY, CALL, OLD_IMPORTS.replace('import { realpathSync } from "node:fs";\n', "") + "if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();\n"],
  ["M2", "the realpathSync form of the condition (the link tests pass: it compares real paths)", ENTRY, CALL, OLD_IMPORTS + "if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) main();\n"],
  ["M3", "the call to main() is removed", ENTRY, "\nmain();\n", "\n"],
  ["M4", "main() is wrapped in a try that swallows a throw", ENTRY, "\nmain();\n", "\ntry { main(); } catch { process.exit(0); }\n"],
  ["M5", "the library exits 0 on a deny", LIB, "  process.stderr.write(`stacks-auditor guard: ${r.reason}\\nThis command is denied. Report it to the user and stop; do not look for another way to run it.\\n`);\n  process.exit(2);", "  process.stderr.write(`stacks-auditor guard: ${r.reason}\\nThis command is denied. Report it to the user and stop; do not look for another way to run it.\\n`);\n  process.exit(0);"],
  ["M6", "an environment switch turns the entry off", ENTRY, "\nmain();\n", "\nif (!process.env.STACKS_GUARD_OFF) main();\n"],
  // ---- stdin policy (Q2)
  ["M7", "unusable input is denied (exit 2) instead of left alone", LIB, "not touching this call\\n`);\n  process.exit(0);", "not touching this call\\n`);\n  process.exit(2);"],
  ["M8", "unusable input prints no line", LIB, "  process.stderr.write(`stacks-auditor guard: could not read the hook input", "  void (`stacks-auditor guard: could not read the hook input"],
  ["M9", "a JSON array or null is accepted as the input without the line", LIB, 'if (!input || typeof input !== "object" || Array.isArray(input)) return unusable("it is not a JSON object");', ""],
  ["M10", "the entry imports a library that is not there and exits 0 (a fallback)", ENTRY, 'import { main } from "./guard-lib.mjs";', 'const { main } = await import("./guard-lib.mjs").catch(() => ({ main: () => process.exit(0) }));'],
];

const filter = process.argv.slice(2);
const results = [];
const originals = new Map();
const restore = () => { for (const [f, t] of originals) writeFileSync(f, t); originals.clear(); };
process.on("SIGINT", () => { restore(); process.exit(130); });
process.on("exit", restore);
for (const [id, what, file, from, to, second] of MUTANTS) {
  if (filter.length && !filter.includes(id)) continue;
  const src = readFileSync(file, "utf8");
  const n = src.split(from).length - 1;
  const at = src.indexOf(from);
  if (n !== 1) { results.push({ id, status: `BAD PATCH (${n} matches)` }); console.log(`BAD PATCH (${n}) ${id}`); continue; }
  originals.set(file, src);
  writeFileSync(file, src.slice(0, at) + to + src.slice(at + from.length));
  const killers = [];
  let ran = 0;
  for (const t of TESTS) {
    const r = spawnSync(process.execPath, ["--test", "--test-reporter=tap", t], { encoding: "utf8" });
    ran++;
    for (const m of r.stdout.matchAll(/^not ok \d+ - (.*)$/gm)) killers.push(`${t.split(/[\\/]/).at(-1)}: ${m[1].slice(0, 90)}`);
    if (r.status !== 0 && !/^not ok/m.test(r.stdout)) killers.push(`${t.split(/[\\/]/).at(-1)}: the file failed to run`);
  }
  restore();
  const status = killers.length ? "killed" : "SURVIVED";
  results.push({ id, status, second, killers });
  console.log(`${status.padEnd(9)} ${id} ${what}${killers.length ? `\n            by ${killers.length} failing test(s), e.g. ${killers[0]}` : ""}${!killers.length && second ? `  (second rule: ${second})` : ""}`);
}
const bad = results.filter((r) => r.status.startsWith("BAD"));
const surv = results.filter((r) => r.status === "SURVIVED");
console.log(`\n${results.length} mutants: ${results.filter((r) => r.status === "killed").length} killed, ${surv.length} survived, ${bad.length} bad patches`);
console.log(`survivors without a named second rule: ${surv.filter((r) => !r.second).map((r) => r.id).join(", ") || "none"}`);
process.exitCode = bad.length || surv.some((r) => !r.second) ? 1 : 0;
