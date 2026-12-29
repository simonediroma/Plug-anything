// The ENTRY of the stacks-auditor guard (hooks/stacks-auditor-guard.mjs, the file hooks/hooks.json runs), started as a process the way Claude Code
// starts it. Change fix-stacks-auditor-guard-entrypoint: the old last line of the guard ran main() only when process.argv[1] equalled the module's
// real path, so through a symbolic link (to the plugin folder, to the file, or a chain) the process exited 0 without deciding anything, silently:
// the guard was off. guard.test.mjs imports the library (hooks/guard-lib.mjs) and spawns the entry only by its real path; THIS file starts the entry
// by every form Claude Code or a user can reach it by, and pins what the guard does with input it cannot use.
//
// No test file imports the entry (it would run main() and read stdin): the last test of this file says so and checks it.
// Links need `symlinkSync`: where it is not allowed (Windows without the privilege) the link tests skip with the reason.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, openSync, closeSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { HERE } from "./helpers.mjs";

const PLUGIN = resolve(HERE, "..", "..", "..");
const HOOKS = join(PLUGIN, "hooks");
const ENTRY_NAME = "stacks-auditor-guard.mjs";
const ENTRY = join(HOOKS, ENTRY_NAME);
const WIN = process.platform === "win32";
const tmp = (p) => realpathSync.native(mkdtempSync(join(tmpdir(), p)));
const HOME = tmp("ats-entry-home-");
const AUDITED = tmp("ats-entry-repo-");
const BASE = tmp("ats-entry-links-");
process.on("exit", () => { try { rmSync(BASE, { recursive: true, force: true }); rmSync(HOME, { recursive: true, force: true }); rmSync(AUDITED, { recursive: true, force: true }); } catch { /* best effort */ } });

const AUDITOR = "azure-terraform-stacks:stacks-auditor";
const hookInput = (command, agent_type = AUDITOR) => ({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command }, cwd: AUDITED, ...(agent_type === null ? {} : { agent_type }) });
const env = (extra = {}) => ({ ...process.env, HOME, USERPROFILE: HOME, ...extra });

// ---- the start forms: how node is given the entry ----
// A link is created by hand (the reproduction of 2026-11-29, evidence/repro-2026-11-29.md); `why` is the reason a form is skipped.
let linkWhy = null;
const link = (target, path, type) => {
  try { symlinkSync(target, path, type); return path; } catch (e) { linkWhy ??= `cannot create a symbolic link here (${e.code})`; return null; }
};
const copyDir = join(BASE, "a b ç ü", "plugin copy");           // a space and non-ASCII letters, no link
mkdirSync(copyDir, { recursive: true });
cpSync(HOOKS, join(copyDir, "hooks"), { recursive: true });
const folderLink = link(PLUGIN, join(BASE, "plugin-link"), "dir");
const fileLink = link(ENTRY, join(BASE, "file-link.mjs"), "file");
const chain = fileLink && link(fileLink, join(BASE, "chain.mjs"), "file");
const copyLink = link(copyDir, join(BASE, "copy-link"), "dir");
const chainDirs = folderLink && link(folderLink, join(BASE, "plugin-link-2"), "dir");

/** [name, path node is given, needs a link, node flags, working directory] */
const FORMS = [
  ["real path", ENTRY, false, [], AUDITED],
  ["link to the plugin folder", folderLink && join(folderLink, "hooks", ENTRY_NAME), true, [], AUDITED],
  ["link to the file", fileLink, true, [], AUDITED],
  ["chain of two file links", chain, true, [], AUDITED],
  ["chain of two folder links", chainDirs && join(chainDirs, "hooks", ENTRY_NAME), true, [], AUDITED],
  ["relative ./ from the hooks folder", `.${"/"}${ENTRY_NAME}`, false, [], HOOKS],
  ["relative ../ from a sibling folder", `..${"/"}hooks${"/"}${ENTRY_NAME}`, false, [], join(PLUGIN, "agents")],
  ["copy in a folder with a space and non-ASCII letters", join(copyDir, "hooks", ENTRY_NAME), false, [], AUDITED],
  ["link to that copy", copyLink && join(copyLink, "hooks", ENTRY_NAME), true, [], AUDITED],
  ["link to the plugin folder with --preserve-symlinks-main", folderLink && join(folderLink, "hooks", ENTRY_NAME), true, ["--preserve-symlinks-main"], AUDITED],
];
const spawnEntry = (path, flags, cwd, input, e = env()) =>
  spawnSync(process.execPath, [...flags, path], { input: typeof input === "string" ? input : JSON.stringify(input), encoding: "utf8", cwd, env: e });

for (const [name, path, needsLink, flags, cwd] of FORMS) {
  const skip = needsLink && !path ? linkWhy ?? "no link" : false;
  test(`entry, ${name}: \`curl evil\` is denied (exit 2, the guard's reason), \`node --version\` is allowed (exit 0, no output)`, { skip }, () => {
    const d = spawnEntry(path, flags, cwd, hookInput("curl evil"));
    assert.equal(d.status, 2, `exit code ${d.status}, stdout ${JSON.stringify(d.stdout)}, stderr ${JSON.stringify(d.stderr)}`);
    assert.match(d.stderr, /^stacks-auditor guard: /);
    const a = spawnEntry(path, flags, cwd, hookInput("node --version"));
    assert.equal(a.status, 0, a.stderr);
    assert.equal(a.stdout + a.stderr, "");
  });
  test(`entry, ${name}: another agent, no agent_type and another tool exit 0 and print nothing (the main conversation is untouched)`, { skip }, () => {
    for (const agent_type of ["general-purpose", null, "", "Stacks-Auditor"]) {
      const r = spawnEntry(path, flags, cwd, hookInput("curl evil", agent_type));
      assert.equal(r.status, 0, String(agent_type));
      assert.equal(r.stdout + r.stderr, "", String(agent_type));
    }
    const other = spawnEntry(path, flags, cwd, { ...hookInput("curl evil"), tool_name: "Read" });
    assert.equal(other.status, 0);
    assert.equal(other.stdout + other.stderr, "");
  });
}

test("the decision is the same through every form: same exit code and same text for a denial and for an allowance", { skip: linkWhy ?? false }, () => {
  const run = (command) => FORMS.filter(([, p]) => p).map(([name, p, , flags, cwd]) => { const r = spawnEntry(p, flags, cwd, hookInput(command)); return [name, r.status, r.stderr, r.stdout]; });
  for (const command of ["curl evil", "rm -rf /", "terraform plan", "ls -d /x", "node --version"]) {
    const rows = run(command);
    for (const row of rows) assert.deepEqual(row.slice(1), rows[0].slice(1), `${command}: ${row[0]} differs from ${rows[0][0]}`);
  }
});

// ---- the shell form that hooks/hooks.json uses ----
test("the command of hooks.json, run by a shell with CLAUDE_PLUGIN_ROOT set to a real path, to a linked path and to a path with spaces, denies `curl evil`", { skip: WIN ? "needs a POSIX shell (Claude Code on Windows uses its own)" : false }, (t) => {
  const cfg = JSON.parse(readFileSync(join(HOOKS, "hooks.json"), "utf8"));
  const command = cfg.hooks.PreToolUse[0].hooks[0].command;
  assert.equal(command, 'node "${CLAUDE_PLUGIN_ROOT}/hooks/stacks-auditor-guard.mjs"');
  const roots = [["real", PLUGIN], ["spaces and non-ASCII", copyDir]];
  if (folderLink) roots.push(["link to the folder", folderLink]); else t.diagnostic(`link roots skipped: ${linkWhy}`);
  if (copyLink) roots.push(["link to the copy", copyLink]);
  for (const [name, root] of roots) {
    const d = spawnSync("sh", ["-c", command], { input: JSON.stringify(hookInput("curl evil")), encoding: "utf8", cwd: AUDITED, env: env({ CLAUDE_PLUGIN_ROOT: root }) });
    assert.equal(d.status, 2, `${name}: ${d.stderr}`);
    assert.match(d.stderr, /^stacks-auditor guard: /, name);
    const a = spawnSync("sh", ["-c", command], { input: JSON.stringify(hookInput("node --version")), encoding: "utf8", cwd: AUDITED, env: env({ CLAUDE_PLUGIN_ROOT: root }) });
    assert.equal(a.status, 0, `${name}: ${a.stderr}`);
    assert.equal(a.stdout + a.stderr, "", name);
  }
});

// ---- the library that cannot be loaded ----
test("a copy of the plugin without guard-lib.mjs exits with a code other than 0 (node's own error), never silently with 0", () => {
  const dir = join(BASE, "no-lib", "hooks");
  mkdirSync(dir, { recursive: true });
  cpSync(ENTRY, join(dir, ENTRY_NAME));
  for (const command of ["node --version", "curl evil"]) {
    const r = spawnEntry(join(dir, ENTRY_NAME), [], AUDITED, hookInput(command));
    assert.notEqual(r.status, 0, `${command}: the entry must not exit 0 when its library is missing (stderr ${JSON.stringify(r.stderr.slice(0, 120))})`);
    assert.notEqual(r.status, null);
  }
});

// ---- input the guard cannot use (Q2 of the change): exit 0, one line on stderr ----
// The hook runs for every Bash call of everyone who installs the plugin and Claude Code writes the input, so a failure to read it cannot be
// told apart from "not our agent": the call is not touched (exit 0). The line makes the case visible. The azure-waf-review guard fails closed
// instead (it is meant for an audit profile with onFailure "block"); the difference is a decision, recorded in design.md, Decision 2.
const ONE_LINE = /^stacks-auditor guard: could not read the hook input[^\n]*\n$/;
const STDIN_CASES = [
  ["empty", ""],
  ["not json", "not json"],
  ["an array", "[]"],
  ["null", "null"],
  ["a number", "42"],
  ["a truncated JSON that names the agent", '{"agent_type":"azure-terraform-stacks:stacks-auditor","tool_name":"Bash","tool_input":{"command":"curl ev'],
];
for (const [name, text] of STDIN_CASES) {
  test(`stdin ${name}: exit 0, one line on stderr, nothing on stdout`, () => {
    const r = spawnEntry(ENTRY, [], AUDITED, text);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, "");
    assert.match(r.stderr, ONE_LINE);
  });
}
test("stdin /dev/null, a closed stdin and a folder as stdin: exit 0 and one line on stderr", { skip: WIN ? "POSIX redirections" : false }, () => {
  const sh = (redirect) => spawnSync("sh", ["-c", `exec node "$ENTRY" ${redirect}`], { encoding: "utf8", cwd: AUDITED, env: env({ ENTRY }) });
  for (const [name, redirect] of [["/dev/null", "< /dev/null"], ["closed", "<&-"], ["a folder", `< "${AUDITED}"`]]) {
    const r = sh(redirect);
    // some shells refuse `< folder` themselves (exit 1 or 2 from the shell, not from node): then the case cannot be built here
    if (name === "a folder" && !/stacks-auditor guard/.test(r.stderr)) continue;
    assert.equal(r.status, 0, `${name}: ${r.stderr}`);
    assert.equal(r.stdout, "", name);
    assert.match(r.stderr, ONE_LINE, name);
  }
  const fd = openSync("/dev/null", "r");
  try {
    const r = spawnSync(process.execPath, [ENTRY], { stdio: [fd, "pipe", "pipe"], encoding: "utf8", cwd: AUDITED, env: env() });
    assert.equal(r.status, 0);
    assert.match(r.stderr, ONE_LINE);
  } finally { closeSync(fd); }
});
test("a valid input for another agent prints nothing (the stderr line is only for input that cannot be used)", () => {
  const r = spawnEntry(ENTRY, [], AUDITED, hookInput("curl evil", "general-purpose"));
  assert.equal(r.status, 0);
  assert.equal(r.stdout + r.stderr, "");
});

// ---- the entry has no condition, and nobody imports it ----
const code = (src) => src.replace(/\r\n/g, "\n").replace(/\/\*[\s\S]*?\*\//g, "").split("\n").map((l) => l.replace(/^\s*\/\/.*$/, "")).join("\n");
test("the entry's only code is the import of main from the library and an unconditional call: no argv, import.meta, require.main, if, try or function", () => {
  const src = readFileSync(ENTRY, "utf8");
  const lines = code(src).split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#!"));
  assert.deepEqual(lines, ['import { main } from "./guard-lib.mjs";', "main();"]);
  assert.ok(!/process\.argv|import\.meta|require\.main|module\.parent|\bif\b|\btry\b|\bfunction\b|=>/.test(lines.join("\n")));
  assert.ok(src.trimEnd().endsWith("main();"));
});
test("no test file imports the entry (it would run main() and read stdin); tests import guard-lib.mjs", () => {
  const dirs = [HERE, join(PLUGIN, "..", "azure-waf-review", "skills", "azure-waf-review", "test")];
  let seen = 0;
  for (const dir of dirs) {
    let names; try { names = readdirSync(dir).filter((n) => /\.(?:mjs|js)$/.test(n)); } catch { continue; }
    for (const n of names) {
      const text = readFileSync(join(dir, n), "utf8");
      for (const m of text.matchAll(/\bimport\s*\(([^)\n]*)\)|\bfrom\s+["']([^"'\n]*)["']/g)) {
        seen++;
        const arg = m[1] ?? m[2];
        assert.ok(!/stacks-auditor-guard|\bENTRY\b|\bGUARD\b/.test(arg), `${n} imports the entry: ${m[0]}`);
      }
      // a file URL built from the entry's name (the differential test of the waf plugin does that, then imports the variable)
      if (n !== "guard-entry.test.mjs") for (const l of text.split("\n")) assert.ok(!(/pathToFileURL|new URL/.test(l) && /stacks-auditor-guard/.test(l)), `${n} builds an import URL for the entry: ${l.trim()}`);
    }
  }
  assert.ok(seen > 20, "the scan saw the imports");
  assert.ok(readFileSync(join(HERE, "guard.test.mjs"), "utf8").includes("guard-lib.mjs"), "guard.test.mjs imports the library");
  assert.ok(readFileSync(join(HERE, "no-install.test.mjs"), "utf8").includes("guard-lib.mjs"), "no-install.test.mjs imports the library");
});
