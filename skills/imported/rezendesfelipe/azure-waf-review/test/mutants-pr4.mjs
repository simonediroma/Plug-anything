// Mutation check of the rules that PR 4 added (the guard hook of the azure-waf-reviewer agent, its registration in hooks/hooks.json, the agent
// file, the final message of `waf.mjs status --message` and the wording of cap-check). Same style as test/mutants.mjs and test/mutants-pr23.mjs
// and, like them, NOT a *.test.mjs file, so `npm test` never runs it: `node test/mutants-pr4.mjs [id ...]`.
// Each mutant turns ONE rule off in the source, runs the test files that must notice, and restores the source. A mutant that SURVIVES is listed
// with the SECOND, independent rule that still stops the attack (or the reason it is equivalent), or it is a gap to fix. Slow on purpose; never
// in CI; the source is restored even when interrupted.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const WAF = join(dirname(fileURLToPath(import.meta.url)), "..");
const PLUGIN = join(WAF, "..", "..");
const GUARD = ["plugin", join("hooks", "guard-lib.mjs")];
const ENTRY = ["plugin", join("hooks", "azure-waf-reviewer-guard.mjs")];
const HOOKS = ["plugin", join("hooks", "hooks.json")];
const AGENT = ["plugin", join("agents", "azure-waf-reviewer.md")];
const MCPDOC = ["plugin", join("references", "azure-mcp-optional.md")];
const ROOT = { waf: WAF, plugin: PLUGIN };
const G = ["guard.test.mjs"];
const A = ["agent.test.mjs"];

/** [id, [root, file], from, to, test files, second rule when it is expected to survive, options] */
export const MUTANTS = [
  // ---- who the guard applies to, and fail closed
  ["G01 any agent_type that contains the name is restricted", GUARD, "!AGENTS.has(input.agent_type)) return allow();", '!String(input.agent_type).includes("waf-review")) return allow();', G],
  ["G02 only the bare agent name is recognized", GUARD, "export const AGENTS = new Set([AGENT, `${PLUGIN}:${AGENT}`]);", "export const AGENTS = new Set([AGENT]);", G],
  ["G03 an internal error allows the call", GUARD, "return deny(`the guard failed on this call (${e?.message ?? e})`); // once it is our agent, an internal error blocks", "return allow();", G],
  ["G04 an HOME that cannot be resolved is ignored", GUARD, "if (problem) return deny(problem);", "if (false) return deny(problem);", G],
  ["G05 an unknown tool is allowed for the agent", GUARD, "return deny(`${JSON.stringify(String(tool).slice(0, 60))} is not a tool this guard knows for the agent`);", "return allow();", G],
  ["G07 a non-ASCII character is allowed in a command", GUARD, String.raw`\u007f-\uffff;&|`, String.raw`\u007f;&|`, G],
  ["G08 a backslash is allowed in a command", GUARD, String.raw`$(){}\\!*?[\]#"']/;`, String.raw`$(){}!*?[\]#"']/;`, G],
  ["G09 quotes are allowed in a command", GUARD, String.raw`[\]#"']/;`, String.raw`[\]#\u0001]/;`, G],
  ["G10 a tilde is allowed anywhere in a word", GUARD, 'const tildeOk = (token) => !token.includes("~") || (token.startsWith("~/") && token.indexOf("~", 1) === -1);', "const tildeOk = () => true;", G],
  ["G11 the tokenizer splits on any white space", GUARD, "cmd.split(/[ \\t]+/).filter(Boolean)", "cmd.split(/\\s+/).filter(Boolean)", G, "EQUIVALENT: every other white space character is a control or non-ASCII character that the FORBIDDEN class (G07) denies before the tokenizer runs"],
  ["G12 an unknown working directory is accepted for Bash", GUARD, 'if (typeof cwd !== "string" || !isAbsolute(cwd) || !realOf(cwd)) return deny("the working directory is not an absolute path of an existing folder (Claude Code', 'if (false) return deny("the working directory is not an absolute path of an existing folder (Claude Code', G, "the run-bound flags and the engine path need the working directory: currentRun and untrusted deny without a valid cwd"],

  // ---- engines
  ["G13 an engine inside the working directory is trusted", GUARD, "if (within(abs, resolve(cwd)) || within(real, cwdReal)) return", "if (false) return", G],
  ["G14 an engine is trusted by its file name, not by its real path", GUARD, "if (!trustedSkillDirs(skill, home).some((d) => same(real, join(d, ...rel))))", "if (false)", G],
  ["G15 an engine path may hold '..'", GUARD, 'if (hasDotDot(given)) return `${what} has a ".." segment`;', "", G, "the real-path comparison of the same function (G14) rejects a path that resolves elsewhere, and the tail check rejects most spellings"],
  ["G16 consent is named in the allowlist of waf.mjs", GUARD, '  status: { flags: { ...WAF_RUN, "--json": BOOL, "--message": BOOL }, need: ["--run"] },\n};', '  status: { flags: { ...WAF_RUN, "--json": BOOL, "--message": BOOL }, need: ["--run"] },\n  consent: { flags: { "--run-id": "run" }, need: ["--run-id"] },\n};', G],
  ["G17 the named denial of consent, reverify and purge is removed", GUARD, "if (Object.hasOwn(NAMED_DENIALS, sub) && !(kind === \"assess\" && sub === \"status\") && !Object.hasOwn(table, sub)) return deny(", "if (false) return deny(", G, "the allowlist of the subcommand: a name that is not in the table is denied with the generic message"],
  ["G18 assess.mjs render is in the allowlist", GUARD, '  status: { flags: { ...OUT, "--json": BOOL }, need: ["--out"] },\n};', '  status: { flags: { ...OUT, "--json": BOOL }, need: ["--out"] },\n  render: { flags: { ...OUT, "--unreviewed": BOOL }, need: ["--out"] },\n};', G, "the explicit denial of assess.mjs render in decideEngine runs before the table lookup (G18b)"],
  ["G18b the explicit denial of assess.mjs render is removed", GUARD, 'if (kind === "assess" && sub === "render") return deny(NAMED_DENIALS.render);', "", G, "render is not in the ASSESS table (G18), so the allowlist check denies it"],
  ["G19 review accepts --approve", GUARD, '  review: { flags: { ...OUT, "--json": BOOL }, need: ["--out"] },', '  review: { flags: { ...OUT, "--json": BOOL, "--approve": BOOL, "--by": "word" }, need: ["--out"] },', G],
  ["G20 an unknown flag is accepted", GUARD, "if (kind === undefined) {", "if (false) {", G, "the value check of an unknown kind (checkValue default) denies the flag with another message"],
  ["G21 a repeated flag is accepted", GUARD, "if (values.has(t)) return {", "if (false) return {", G],
  ["G22 a subcommand is not required to come first", GUARD, 'if (sub === undefined || sub.startsWith("-")) return deny(', "if (false) return deny(", G, "a flag is not a subcommand of any table, so the allowlist check right after denies it"],
  ["G23 --root is accepted for any subcommand of assess.mjs", GUARD, '  inventory: { flags: { ...OUT, "--json": BOOL }, need: ["--out"] },', '  inventory: { flags: { ...OUT, "--json": BOOL, "--root": "root" }, need: ["--out"] },', G],
  ["G24 --root may be any folder", GUARD, 'const w = exactInRun(v, ["collected"], cur, c, flag);', "const w = null;", G],
  ["G25 a run that is not the current one is accepted", GUARD, "return v === cur.id ? null :", "return true ? null :", G],
  ["G26 --out may be any folder", GUARD, 'case "out": return need() ?? exactInRun(v, [], cur, c, flag);', 'case "out": return need();', G],
  ["G27 the scope file may be any file", GUARD, 'const why = untrusted(v, flag, "azure-waf-review", ["references", "scope.azure-waf.pt-BR.json"], c);', "const why = null;", G],
  ["G28 the control list may be any file", GUARD, 'const why = untrusted(v.slice(i + 1), flag, "azure-waf-review", ["catalog", "azure-waf-controls.json"], c);', "const why = null;", G],
  ["G29 the catalog framework name is not checked", GUARD, 'if (i < 0 || v.slice(0, i) !== "azure-waf") return', "if (i < 0) return", G],
  ["G30 severity badges need only one of the two files", GUARD, "if (spec.together && spec.together.some((n) => values.has(n)) && !spec.together.every((n) => values.has(n))) return", "if (false) return", G],
  ["G31 pillars may repeat or hold an unknown name", GUARD, 'pillars: (v) => { const l = v.split(","); return l.every((p) => PILLARS.includes(p)) && new Set(l).size === l.length ? null :', "pillars: (v) => { const l = v.split(\",\"); return true ? null :", G],
  ["G32 the check id has no format", GUARD, "check: (v) => (/^[A-Z]{2}-[A-Z0-9]+(?:-[A-Z0-9]+)*-[0-9]{3}$/.test(v) ?", "check: (v) => (true ?", G],
  ["G33 ls accepts other options", GUARD, 'if (t[1] === "-d" && t.length > 2 && t.slice(2).every(isPath))', 'if (t[1].startsWith("-") && t.length > 2 && t.slice(2).every(isPath))', G],
  ["G34 ls and test may probe the places that hold secrets", GUARD, "const probe = (token) => { const why = sensitive(expand(token, cwd, home), c);", "const probe = (token) => { const why = null;", G],
  ["G35 az is not named", GUARD, 'case "az":\n      return deny(', 'case "azz":\n      return deny(', G, "the default of the switch denies every command that is not on the allowlist"],
  ["G36 a command that is not on the allowlist is allowed", GUARD, "default:\n      return deny(`", "default:\n      return allow(); void (`", G],

  // ---- the current run
  ["G37 a tie between two consents is accepted", GUARD, "if (tied.length > 1) return {", "if (false) return {", G],
  ["G38 the oldest consent is the current run", GUARD, "const top = Math.max(...found.map((f) => f.t));", "const top = Math.min(...found.map((f) => f.t));", G],
  ["G39 a link in place of waf-review is followed", GUARD, 'if (st.isSymbolicLink()) return { problem: "waf-review is a symbolic link; the guard does not follow it" };', "", G],
  ["G40 a run folder that is a link can be the current run", GUARD, "if (d.isSymbolicLink() || !d.isDirectory()) continue;", "if (!d.isDirectory()) continue;", G, "EQUIVALENT: lstat of a link reports isDirectory() false, so the second half of the condition skips it"],
  ["G41 a consent.json that is a link counts", GUARD, "if (c.isSymbolicLink() || !c.isFile()) continue;", "if (!c.isFile()) continue;", G, "EQUIVALENT: lstat of a link reports isFile() false"],
  ["G42 a run without consent can be the current run", GUARD, 'const c = lstatSync(join(base, name, "consent.json"));', "const c = { isSymbolicLink: () => false, isFile: () => true, mtimeMs: 1 };", G],

  // ---- Write, Edit, Read, Grep, Glob
  ["G43 Write may create another file of the run", GUARD, 'const WRITABLE = ["assessment.json", "questionnaire.answers.json"];', 'const WRITABLE = ["assessment.json", "questionnaire.answers.json", "map.json"];', G],
  ["G44 Write ignores the run folder", GUARD, "if (!real || !same(real, join(cur.real, name))) return deny(", "if (false) return deny(", G],
  ["G45 Write follows a link in place of the file", GUARD, "if (l.isSymbolicLink()) return deny(", "if (false) return deny(", G, "the real-path comparison just above: a link to anything but the file itself resolves elsewhere and is denied"],
  ["G46 Edit is judged like Read", GUARD, 'if (tool === "Write" || tool === "Edit") {', 'if (tool === "Write") {', G],
  ["G47 a relative path is not resolved against the working directory", GUARD, "const abs = isAbsolute(raw) ? resolve(raw) : resolve(cwd, raw);", "const abs = resolve(raw);", G, "the process working directory of the test is not the audit folder, but a relative path still resolves outside the run: denied by the real-path comparison"],
  ["G48 a path with '..' is accepted", GUARD, "if (hasDotDot(p)) return 'the path has a \"..\" segment';", "", G, "the real-path comparison: a path that leaves the run resolves elsewhere"],
  ["G49 the places that hold secrets are not named for Read (as written)", GUARD, "const why = sensitive(abs, c);\n  if (why) return deny(`${tool}: ${why}; it is not allowed`);", "", G, "the same check on the resolved path, two lines below (G49b); sensitive() also resolves the path itself"],
  ["G49b the places that hold secrets are not named for Read (resolved)", GUARD, "const why2 = sensitive(real, c);\n  if (why2) return deny(`${tool}: ${why2}; it is not allowed`);", "", G, "the same check on the path as written (G49)"],
  ["G49c both checks of the secret places are removed for Read", GUARD, "const why = sensitive(abs, c);\n  if (why) return deny(`${tool}: ${why}; it is not allowed`);", "", G, undefined, { extra: [["const why2 = sensitive(real, c);\n  if (why2) return deny(`${tool}: ${why2}; it is not allowed`);", ""]] }],
  ["G18c assess.mjs render is allowed by both of its denials", GUARD, 'if (kind === "assess" && sub === "render") return deny(NAMED_DENIALS.render);', "", G, undefined, { extra: [['  status: { flags: { ...OUT, "--json": BOOL }, need: ["--out"] },\n};', '  status: { flags: { ...OUT, "--json": BOOL }, need: ["--out"] },\n  render: { flags: { ...OUT, "--unreviewed": BOOL }, need: ["--out"] },\n};']] }],
  ["G50 Read is allowed anywhere under the working directory", GUARD, "const roots = [...(cur.problem ? [] : [cur.real]), ...skillRoots(home)];", "const roots = [cwd, ...skillRoots(home)];", G],
  ["G51 a link inside the run that points out is followed", GUARD, "const real = futureReal(abs);\n  if (!real) return deny(`${tool}: the path does not resolve", "const real = abs;\n  if (false) return deny(`${tool}: the path does not resolve", G],
  ["G52 Grep and Glob without a path are accepted", GUARD, 'if ((tool === "Grep" || tool === "Glob") && (raw === undefined || raw === null || raw === ""))', "if (false)", G, "pathTextProblem denies a path that is not a string, which an absent path is"],
  ["G53 a glob may hold '..'", GUARD, `if (g.includes("..")) return 'the glob holds ".."';`, "", G],
  ["G54 a glob may start with an absolute path", GUARD, "if (/(^|[{,])\\s*[/~]/.test(g) || /(^|[{,])\\s*[A-Za-z]:/.test(g)) return", "if (false) return", G],
  ["G55 the state folder of the alias file is readable", GUARD, "if (stateDirs(home, env).some((d) => within(f, d))) return", "if (false) return", G, "the file name `aliases.json` is denied by SENSITIVE_FILES, and the folder is outside the run and the skill folders"],
  ["G56 aliases.json is not a sensitive file name", GUARD, '"id_ed25519", "aliases.json",', '"id_ed25519",', G, "the state-folder rule (G55) denies the folder where the alias file lives"],
  ["G57 .env files are readable inside the run", GUARD, 'if (base === ".env" || base.startsWith(".env.")) return', "if (false) return", G],
  ["G58 ~/.claude/projects is not named", GUARD, 'if (segs[i] === ".claude" && segs[i + 1] === "projects") return', "if (false) return", G, "the allowed roots (G50): the transcripts are outside the run and the skill folders"],
  ["G59 the Windows rules refuse nothing", GUARD, "if (/^(\\\\\\\\|\\/\\/)/.test(p)) return \"a network (UNC) path is not accepted\";", "", G],
  ["G60 a path text with a control character is accepted", GUARD, 'if (/[\\u0000-\\u001f\\u007f]/.test(p)) return "the path holds a control character";', "", G, "the path then fails the name or the real-path comparison"],

  // ---- MCP
  ["G61 any tool of the server is allowed", GUARD, "if (!MCP_TOOLS.includes(tool)) return deny(", "if (false) return deny(", G],
  ["G62 another MCP server is allowed", GUARD, 'if (typeof toolName !== "string" || !toolName.startsWith(prefix)) return deny(', "if (false) return deny(", G, "the exact tool list (G61): the rest of another server's name is never one of the listed tools"],
  ["G64 only the exact parameter name is judged", GUARD, "const AUTH_KEY = /auth/i;", "const AUTH_KEY = /^authentication method$/i;", G],
  ["G66 the value credential is not required exactly", GUARD, 'if (v !== "credential") return deny(', 'if (String(v).toLowerCase() !== "credential") return deny(', G],

  // ---- review of PR 4: B1, I1, I3, N2, N3, N4, N5
  ["B1 main() runs only when the path of the entry equals import.meta.url", ENTRY, "\nmain();\n", "\nif (process.argv[1] === new URL(import.meta.url).pathname) main();\n", G],
  ["I1a empty input exits 0", GUARD, 'if (!raw.trim()) { refuse("the hook input is empty, so the call is denied"); return; }', "if (!raw.trim()) process.exit(0);", G],
  ["I1b unreadable input exits 0", GUARD, "} catch (e) { refuse(`the hook input could not be read", "} catch (e) { process.exit(0); refuse(`the hook input could not be read", G],
  ["I1c input that is not JSON exits 0", GUARD, 'catch { refuse("the hook input could not be parsed as JSON, so the call is denied"); return; }', "catch { process.exit(0); }", G],
  ["I1d input that is not an object exits 0", GUARD, 'if (!input || typeof input !== "object" || Array.isArray(input)) { refuse("the hook input is not a JSON object', 'if (false) { refuse("the hook input is not a JSON object', G],
  ["I3a the newest consent is not validated", GUARD, "const bad = consentFileProblem(text, win.id, now);\n  if (bad) return", "const bad = null;\n  if (bad) return", G],
  ["I3b a consent dated in the future by its modification time can be the current run", GUARD, "if (win.t > now + CLOCK_MARGIN_MS) return {", "if (false) return {", G],
  ["I3c createdAt in the future is accepted", GUARD, 'if (t > now + CLOCK_MARGIN_MS) return "its createdAt is in the future";', "", G],
  ["I3d the run id of the consent need not be the folder's", GUARD, 'if (c.runId !== runId) return "its runId is not the name of its folder";', "", G],
  ["I3e the schema of the consent is not checked", GUARD, 'if (c.schema !== "waf-consent/1") return "its schema is not waf-consent/1";', "", G],
  ["I3f the stage of the consent is not checked", GUARD, 'if (!["nonprod", "prod", "root-mg"].includes(c.stage)) return', "if (false) return", G],
  ["I3g the hashes of the consent are not checked", GUARD, 'if (!HEX64.test(c.textSha256 ?? "") || !HEX64.test(c.storedTextSha256 ?? "")) return', "if (false) return", G],
  ["I3h an oversized consent is read", GUARD, "if (text.length > MAX_CONSENT_BYTES) return", "if (false) return", G, "the size of the file is also checked before it is read (win.size > MAX_CONSENT_BYTES in currentRun), and an oversized text is not JSON of the shape either"],
  ["N2 the grammar allows a flag the shapes do not list", GUARD, '"--scope-file": "scopefile" }, need:', '"--scope-file": "scopefile", "--model-reported-by": "word" }, need:', G],
  ["N3a any MCP input key is accepted", GUARD, "if (!expected.has(keyForm(k))) return deny(", "if (false) return deny(", G],
  ["N3b an MCP value may be an object", GUARD, "if (!ok) return deny(", "if (false) return deny(", G],
  ["N4 the agent writes the plugin variable in a command line", AGENT, "ls -d <plugin-folder>/skills/azure-waf-review/scripts/waf.mjs ~/.claude", "ls -d ${CLAUDE_PLUGIN_ROOT}/skills/azure-waf-review/scripts/waf.mjs ~/.claude", A],
  ["N5 the agent file does not say that tools outside the matchers depend on the frontmatter", AGENT, "A tool that is outside the seven matchers (`WebFetch`, `WebSearch`, `Task` and the like) is never seen by the guard: the only thing that keeps you from it is the `tools` list of this file's frontmatter. ", "", A],
  ["F05 the engine's message does not say that it is no evidence of the guard", ["waf", "scripts/lib/finalmessage.mjs"], 'L.push("guardEvidence: none: this message cannot show that the guard hook was active; the Azure role of the identity is what keeps the tenant read-only");', "", ["final-message.test.mjs"]],
  // ---- the hook, its exit code, its registration
  ["G67 a denial exits with 1", GUARD, "process.exit(2); };", "process.exit(1); };", G],
  ["H01 onFailure is continue", HOOKS, '"onFailure": "block"', '"onFailure": "continue"', A, undefined, { all: true }],
  ["H02 the Read matcher is gone", HOOKS, '"matcher": "Read"', '"matcher": "Readx"', A],
  ["H03 the MCP matcher is gone", HOOKS, '"matcher": "mcp__azure-waf__.*"', '"matcher": "mcp__azure-waf__"', A],
  ["H04 the hook runs in shell form", HOOKS, '"command": "node"', '"command": "node ${CLAUDE_PLUGIN_ROOT}/hooks/azure-waf-reviewer-guard.mjs"', A, undefined, { all: true }],
  ["H05 the hook runs another script", HOOKS, '"${CLAUDE_PLUGIN_ROOT}/hooks/azure-waf-reviewer-guard.mjs"', '"${CLAUDE_PLUGIN_ROOT}/hooks/stacks-auditor-guard.mjs"', A, undefined, { all: true }],

  // ---- the agent file, the optional MCP document, the message, cap-check
  ["A01 the agent may use another tool", AGENT, "tools: Read, Grep, Glob, Write, Edit, Bash, mcp__azure-waf__*", "tools: Read, Grep, Glob, Write, Edit, Bash, WebFetch, mcp__azure-waf__*", A],
  ["A02 the agent file carries a forbidden field", AGENT, "model: inherit\n---", "model: inherit\npermissionMode: bypassPermissions\n---", A],
  ["A03 the agent does not pre-load assessment-report", AGENT, "  - assessment-report\n", "", A],
  ["A04 a shape in the agent file differs from the guard's", AGENT, "node <waf-engine> render --run <id>\n", "node <waf-engine> render --run <id> --force\n", A],
  ["A05 'Nothing in the tenant was changed' is unconditional", AGENT, "**only if no command was denied and you made no write call**", "**always**", ["final-message.test.mjs"]],
  ["A06 the agent file holds example prompts", AGENT, "# Azure Well-Architected reviewer\n", "# Azure Well-Architected reviewer\n\nSee references/prompts.md.\n", A],
  ["M01 the MCP document pins @latest", MCPDOC, '"@azure/mcp@3.0.0",', '"@azure/mcp@latest",', ["mcp-doc.test.mjs"]],
  ["M02 the MCP document drops --read-only", MCPDOC, '        "--read-only",\n', "", ["mcp-doc.test.mjs"]],
  ["M03 the MCP document adds a storage tool", MCPDOC, '"--tool", "azmcp_group_list",', '"--tool", "azmcp_group_list",\n        "--tool", "azmcp_storage_account_get",', ["mcp-doc.test.mjs"]],
  ["F01 the final message prints a severity that the engine does not have", ["waf", "scripts/lib/finalmessage.mjs"], "L.push(`severity: ${j.severity ? pairs(j.severity, SEV) : na(j.severityNote ?? \"cap-check has not passed\")}`);", "L.push(`severity: ${pairs(j.severity ?? {}, SEV)}`);", ["final-message.test.mjs"]],
  ["F02 the final message names the report that was not rendered", ["waf", "scripts/lib/finalmessage.mjs"], 'L.push(`report: ${j.reportRendered ?', 'L.push(`report: ${true ?', ["final-message.test.mjs"]],
  ["F03 awaitingReverify is always zero", ["waf", "scripts/waf.mjs"], "if (j.severity === null && j.findings) {", "if (false) {", ["final-message.test.mjs"]],
  ["F04 the message ignores a broken seal", ["waf", "scripts/lib/finalmessage.mjs"], "L.push(`sealChecked: ${j.sealChecked}`);", "L.push(`sealChecked: true`);", ["final-message.test.mjs"], "status --json (the source of the numbers) carries the same field, tested by status-1b.test.mjs; a broken seal is also visible in sealFailures"],
  ["C01 cap-check offers lowering a rating again", ["waf", "scripts/lib/capcheck.mjs"], "or keep the finding Critical and declare that the gate was not passed", "or lower impact or likelihood with an honest rationale; keep the finding Critical and declare that the gate was not passed", ["review-pr4.test.mjs"]],
];

const filter = process.argv.slice(2);
const results = [];
const originals = new Map();
const restore = () => { for (const [f, t] of originals) writeFileSync(f, t); originals.clear(); };
process.on("SIGINT", () => { restore(); process.exit(130); });
process.on("exit", restore);
for (const [id, [root, file], from, to, tests, second, opts] of MUTANTS) {
  if (filter.length && !filter.some((x) => id.startsWith(x))) continue;
  const f = join(ROOT[root], file);
  const src = readFileSync(f, "utf8");
  const n = src.split(from).length - 1;
  if (opts?.all ? n < 1 : n !== 1) { results.push({ id, status: `BAD PATCH (${n} matches)` }); console.log(`BAD PATCH (${n}) ${id}`); continue; }
  originals.set(f, src);
  let mutated = opts?.all ? src.split(from).join(to) : src.replace(from, () => to);
  // a double mutant: further patches of the same file, each of which must match exactly once
  let badExtra = false;
  for (const [xf, xt] of opts?.extra ?? []) { if (mutated.split(xf).length - 1 !== 1) badExtra = true; mutated = mutated.replace(xf, () => xt); }
  if (badExtra) { restore(); results.push({ id, status: "BAD PATCH (extra)" }); console.log(`BAD PATCH (extra) ${id}`); continue; }
  writeFileSync(f, mutated);
  const r = spawnSync(process.execPath, ["--test", ...tests.map((t) => join(WAF, "test", t))], { encoding: "utf8" });
  restore();
  results.push({ id, status: r.status === 0 ? "SURVIVED" : "killed", second });
  console.log(`${results.at(-1).status.padEnd(9)} ${id}${r.status === 0 && second ? `  (second rule: ${second})` : ""}`);
}
const bad = results.filter((r) => r.status.startsWith("BAD"));
const surv = results.filter((r) => r.status === "SURVIVED");
console.log(`\n${results.length} mutants: ${results.filter((r) => r.status === "killed").length} killed, ${surv.length} survived, ${bad.length} bad patches`);
console.log(`survivors without a named second rule: ${surv.filter((r) => !r.second).map((r) => r.id).join(", ") || "none"}`);
process.exitCode = bad.length || surv.some((r) => !r.second) ? 1 : 0;
