// The guard of the azure-waf-reviewer subagent (plugins/azure-waf-review/hooks/azure-waf-reviewer-guard.mjs), OpenSpec change
// add-azure-waf-review-agent, PR 4, tasks 4.3 and 1.x (the control that closes the vectors PR 1b left "tamper-evident").
// Written before the implementation (red first). The guard is one layer, not a guarantee: these tests pin what it does when it runs.
//
// NOT covered here, and said so (design, "Not verified"): the live `agent_type` Claude Code sends for this agent, that the Write, Edit,
// Read, Grep, Glob and MCP matchers fire for a subagent, the exact way Claude Code reports the paths of Grep and Glob to the hook, a
// check-then-use race on symbolic links, native Windows PowerShell and cmd (the shell oracle runs bash only), and the fail-open cases
// (Claude Code before 2.1.295, or hooks disabled by an administrator).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join as pjoin, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PHRASES, baseArgs, consentCtx, consentTransport, scriptedIo } from "./prod-helpers.mjs";

// every path pasted into a command is written with forward slashes (the guard denies a backslash), on every OS
const sh = (p) => p.replaceAll("\\", "/");
const join = (...parts) => sh(pjoin(...parts));
const HERE = fileURLToPath(new URL(".", import.meta.url));
const SKILL = sh(resolve(HERE, ".."));
const PLUGIN = sh(resolve(HERE, "..", "..", ".."));
// the hook entry (always runs main) and the library with the logic (importable by the tests)
const GUARD_FILE = join(PLUGIN, "hooks", "azure-waf-reviewer-guard.mjs");
const LIB_FILE = join(PLUGIN, "hooks", "guard-lib.mjs");
const G = await import(pathToFileURL(LIB_FILE).href);
const { AGENT, AGENTS, MCP_TOOLS, SHAPES, decide, decideFile, decideMcp, guard, expand, tokenize, homeProblem, currentRun, winPathProblem, USER_SKILL_FOLDERS } = G;

const made = [];
process.on("exit", () => { for (const d of made) { try { rmSync(d, { recursive: true, force: true }); } catch { /* left */ } } });
const tmp = (p) => { const d = realpathSync.native(mkdtempSync(pjoin(tmpdir(), p))); made.push(d); return sh(d); };
const write = (f, text = "x\n") => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, text); return f; };
const stub = (f) => write(f, "// stub engine for the guard tests\n");
// a consent.json as the engine writes it (a real one, produced by the library with a scripted terminal and a toy transport), used as the template
const TEMPLATE = await (async () => {
  const { runConsent } = await import("../scripts/lib/consent.mjs");
  const r = await runConsent({ args: baseArgs({ runId: "tpl" }), transport: consentTransport(), io: scriptedIo([PHRASES.yes]), ...consentCtx() });
  if (!r.ok) throw new Error(`the template consent was refused: ${r.message}`);
  return r.consent;
})();
const consentText = (id, over = {}) => `${JSON.stringify({ ...TEMPLATE, runId: id, ...over })}\n`;
const writeConsent = (base, id, over) => write(join(base, id, "consent.json"), consentText(id, over));

const E_WAF = join(SKILL, "scripts", "waf.mjs");
const E_DIAG = join(PLUGIN, "skills", "architecture-diagram", "scripts", "diagram.mjs");
const E_ASSESS = join(PLUGIN, "..", "assessment-report", "skills", "assessment-report", "scripts", "assess.mjs");
const SCOPE_FILE = join(SKILL, "references", "scope.azure-waf.pt-BR.json");
const CONTROLS = join(SKILL, "catalog", "azure-waf-controls.json");

// a fake home with engines installed in the user's skills folder, and an audit folder (the working directory) with two runs
const HOME = tmp("wafg-home-");
const U_WAF = stub(join(HOME, ".gemini", "skills", "azure-waf-review", "scripts", "waf.mjs"));
const U_ASSESS = stub(join(HOME, ".claude", "skills", "assessment-report", "scripts", "assess.mjs"));
const WORK = tmp("wafg-work-");
const R = "waf-review/r1";
const RUN = join(WORK, "waf-review", "r1");
const OTHER = join(WORK, "waf-review", "r0");
for (const [id, t] of [["r0", 1_700_000_000], ["r1", 1_700_001_000]]) {
  mkdirSync(join(WORK, "waf-review", id, "collected"), { recursive: true });
  writeConsent(join(WORK, "waf-review"), id);
  utimesSync(join(WORK, "waf-review", id, "consent.json"), t, t);
  write(join(WORK, "waf-review", id, "run.json"), "{}\n");
  write(join(WORK, "waf-review", id, "collected", "manifest.json"), "{}\n");
}
mkdirSync(join(WORK, "waf-review", "rnoconsent"), { recursive: true }); // not a run the user consented to
const STATE = join(HOME, ".local", "state");
const ENV = { XDG_STATE_HOME: STATE };
const ctx = { cwd: WORK, home: HOME, env: { ...ENV } };
const symlinks = (() => { try { symlinkSync(OTHER, join(WORK, "waf-review", "rlink"), "dir"); return true; } catch { return false; } })();

// runs the script as the hook does: JSON on stdin, exit code and stderr out
const hook = (input, { home = HOME, env = {} } = {}) => {
  const e = { ...process.env, HOME: home, USERPROFILE: home, ...ENV, ...env };
  for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k];
  const r = spawnSync(process.execPath, [GUARD_FILE], { input: typeof input === "string" ? input : JSON.stringify(input), encoding: "utf8", env: e });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
};
const bashCall = (command, over = {}) => ({ hook_event_name: "PreToolUse", agent_type: AGENT, tool_name: "Bash", tool_input: { command }, cwd: WORK, ...over });
const toolCall = (tool_name, tool_input, over = {}) => ({ hook_event_name: "PreToolUse", agent_type: AGENT, tool_name, tool_input, cwd: WORK, ...over });
const ok = (cmd) => { const d = decide(cmd, ctx); assert.equal(d.allow, true, `${cmd}: ${d.reason}`); };
const no = (cmd, re) => { const d = decide(cmd, ctx); assert.equal(d.allow, false, `${cmd} should be denied`); assert.ok(d.reason, "a denial has a reason"); if (re) assert.match(d.reason, re, cmd); };
const fok = (tool, input) => { const d = decideFile(tool, input, ctx); assert.equal(d.allow, true, `${tool} ${JSON.stringify(input)}: ${d.reason}`); };
const fno = (tool, input, re) => { const d = decideFile(tool, input, ctx); assert.equal(d.allow, false, `${tool} ${JSON.stringify(input)} should be denied`); assert.ok(d.reason); if (re) assert.match(d.reason, re); };

// ---------------------------------------------------------------------------------------------------------------------------------
// who the guard applies to
// ---------------------------------------------------------------------------------------------------------------------------------
test("the agent names in the guard are exactly the two literals of the spec, and equal the agent file and the manifest", () => {
  assert.equal(AGENT, "azure-waf-reviewer");
  assert.deepEqual([...AGENTS].sort(), ["azure-waf-review:azure-waf-reviewer", "azure-waf-reviewer"]);
  const plugin = JSON.parse(readFileSync(join(PLUGIN, ".claude-plugin", "plugin.json"), "utf8"));
  assert.equal(plugin.name, "azure-waf-review");
  const agent = readFileSync(join(PLUGIN, "agents", "azure-waf-reviewer.md"), "utf8");
  assert.match(agent, /^name: azure-waf-reviewer$/m);
});

test("another agent, the main conversation or an odd agent_type: exit 0 and no output, for every tool and even for hostile input", () => {
  const types = [undefined, null, "", "general-purpose", "stacks-auditor", "azure-terraform-stacks:stacks-auditor", "Azure-WAF-Reviewer", "AZURE-WAF-REVIEW:AZURE-WAF-REVIEWER", "azure-waf-reviewer ", " azure-waf-reviewer", "azure-waf-reviewer\n", "azure-waf-reviewer2", "x-azure-waf-reviewer", "other:azure-waf-reviewer", "azure-waf-review:azure-waf-reviewer:x", "azure-waf-review:", "azure‐waf-reviewer", "azure-waf-revіewer", ["azure-waf-reviewer"], { a: 1 }, 7, true];
  const calls = [
    (t) => bashCall("az login; rm -rf /", { agent_type: t }),
    (t) => toolCall("Write", { file_path: "/etc/passwd", content: "x" }, { agent_type: t }),
    (t) => toolCall("Read", { file_path: join(HOME, ".azure", "msal_token_cache.json") }, { agent_type: t }),
    (t) => toolCall("Grep", { pattern: "x" }, { agent_type: t }),
    (t) => toolCall("mcp__other__thing", { auth: "key" }, { agent_type: t }),
  ];
  for (const t of types) for (const mk of calls) {
    const input = mk(t);
    if (t === undefined) delete input.agent_type;
    const r = hook(input);
    assert.equal(r.code, 0, `${JSON.stringify(t)}: ${r.stderr}`);
    assert.equal(r.stdout + r.stderr, "", `${JSON.stringify(t)} prints nothing`);
  }
});

test("a recognized agent is restricted under both names; the namespaced one is the value Claude Code sends for a plugin subagent (taken from the precedent, not verified for this agent)", () => {
  for (const agent_type of ["azure-waf-reviewer", "azure-waf-review:azure-waf-reviewer"]) {
    assert.equal(hook(bashCall("az group list", { agent_type })).code, 2, agent_type);
    assert.equal(hook(bashCall("node --version", { agent_type })).code, 0, agent_type);
    assert.match(hook(bashCall("az group list", { agent_type })).stderr, /azure-waf-reviewer guard: /);
  }
});

test("fail closed once recognized: an internal error, HOME that cannot be resolved, and an unknown or absent tool all deny; nobody else is touched", () => {
  const boom = () => { throw new Error("uv_os_homedir returned ENOENT"); };
  for (const agent_type of ["azure-waf-reviewer", "azure-waf-review:azure-waf-reviewer"]) {
    const r = guard(bashCall("node --version", { agent_type }), { homeOf: boom });
    assert.equal(r.allow, false);
    assert.match(r.reason, /guard failed|ENOENT/);
    assert.equal(guard(bashCall("node --version", { agent_type: "general-purpose" }), { homeOf: boom }).allow, true, "anyone else is untouched, even when the home cannot be resolved");
  }
  assert.equal(guard({ ...bashCall("node --version"), tool_name: undefined }, { home: HOME, env: { HOME } }).allow, false);
  assert.equal(guard(toolCall("WebFetch", { url: "https://x.example" }), { home: HOME, env: { HOME } }).allow, false);
  assert.equal(guard(toolCall("Task", {}), { home: HOME, env: { HOME } }).allow, false);
  assert.equal(guard(toolCall("Bash", null), { home: HOME, env: { HOME } }).allow, false);
  assert.equal(guard(toolCall("Bash", { command: 42 }), { home: HOME, env: { HOME } }).allow, false);
  assert.equal(guard({ agent_type: AGENT }, { home: HOME, env: { HOME } }).allow, false);
});

test("home check: an empty or relative HOME denies the agent on every tool and not anyone else; HOME equal to the home directory decides as usual", () => {
  assert.match(homeProblem({ HOME: "" }, "/home/u") ?? "", /HOME/);
  assert.match(homeProblem({ HOME: "rel" }, "/home/u") ?? "", /absolute/);
  assert.match(homeProblem({ HOME: "/other" }, "/home/u") ?? "", /differs/);
  assert.equal(homeProblem({}, "/home/u"), null);
  assert.equal(homeProblem({ HOME: "/home/u" }, "/home/u"), null);
  for (const mk of [() => bashCall("node --version"), () => toolCall("Read", { file_path: join(RUN, "run.json") })]) {
    const r = hook(mk(), { env: { HOME: "" } });
    assert.equal(r.code, 2);
    assert.match(r.stderr, /HOME/);
    assert.equal(hook({ ...mk(), agent_type: "general-purpose" }, { env: { HOME: "" } }).code, 0);
  }
});

// ---------------------------------------------------------------------------------------------------------------------------------
// Bash: what is allowed
// ---------------------------------------------------------------------------------------------------------------------------------
const ALLOWED = [
  `ls -d ${E_WAF} ~/.gemini/skills/azure-waf-review/scripts/waf.mjs ~/.copilot/skills/azure-waf-review/scripts/waf.mjs`,
  `ls -d ${E_ASSESS} ~/.claude/skills/assessment-report/scripts/assess.mjs`,
  `test -f ${E_WAF}`, `test -d ${R}`, `test -f ${R}/consent.json`, "node --version",
  `node ${E_WAF} plan --run-id r1`, `node ${E_WAF} plan --run-id r1 --pillars security,reliability`, `node ${E_WAF} plan --run-id r1 --pillars security --json`,
  `node ${E_WAF} collect --run r1`, `node ${E_WAF} collect --pillar security --run ${R}`, `node ${E_WAF} collect --run r1 --pillar cost --check CO-ORP-001 --resume --json`,
  `node ${E_WAF} seal-check --run r1`, `node ${E_WAF} seal-check --run r1 --require-assessment --json`,
  `node ${E_WAF} coverage --run r1`, `node ${E_WAF} coverage --run r1 --lang pt-BR --json`, `node ${E_WAF} questionnaire --run r1`,
  `node ${E_WAF} map --run r1 --lang pt-BR`, `node ${E_WAF} topology --run r1 --mode dependencies --lang pt-BR --levels L0,L1,L2`, `node ${E_WAF} topology --run r1 --mode iam`, `node ${E_WAF} cap-check --run r1`,
  `node ${E_WAF} render --run r1`, `node ${E_WAF} status --run r1 --json`, `node ${E_WAF} status --run r1 --message`, `node ${E_WAF} status --run ${RUN}`,
  `node ${U_WAF} status --run r1`,
  `node ${E_ASSESS} init --out ${R} --root ${R}/collected --model claude-sonnet-5-5 --client Cliente-Exemplo --title Revisao-WAF --author Autor --version 1.0 --date 2026-11-29 --lang pt-BR --scope-file ${SCOPE_FILE}`,
  `node ${E_ASSESS} init --out ${RUN} --root ${RUN}/collected --model unknown --scope-file ${SCOPE_FILE}`,
  `node ${E_ASSESS} inventory --out ${R}`, `node ${E_ASSESS} verify --out ${R} --catalog azure-waf=${CONTROLS}`, `node ${E_ASSESS} classify --out ${R}`,
  `node ${E_ASSESS} check --out ${R} --json`, `node ${E_ASSESS} review --out ${R}`, `node ${E_ASSESS} finish --out ${R}`, `node ${E_ASSESS} status --out ${R} --json`,
  `node ${U_ASSESS} status --out ${R}`,
  `node ${E_DIAG} build --topology ${R}/topology.json --out ${R}/diagram/architecture.drawio --lang pt-BR`,
  `node ${E_DIAG} build --topology ${R}/topology.json --out ${R}/diagram/architecture.drawio --severity-summary ${R}/severity-summary.json --assessment ${R}/assessment.json`,
  `node ${E_DIAG} check ${R}/diagram/architecture.drawio`, `node ${E_DIAG} check ${R}/diagram/architecture.drawio --edited`,
];

test("every allowed shape (ls, test, node --version and the three engines with their flag allowlists) is allowed", () => {
  for (const cmd of ALLOWED) ok(cmd);
});

test("the same decisions through the real hook process: exit 0 and nothing printed for each allowed command, exit 2 with the reason on stderr for a denied one", () => {
  for (const cmd of ALLOWED.slice(0, 12)) { const r = hook(bashCall(cmd)); assert.equal(r.code, 0, `${cmd}: ${r.stderr}`); assert.equal(r.stdout + r.stderr, ""); }
  for (const cmd of ["az group list", `node ${E_WAF} consent --run-id r1`, "ls -d x; ls"]) {
    const r = hook(bashCall(cmd));
    assert.equal(r.code, 2, cmd);
    assert.match(r.stderr, /^azure-waf-reviewer guard: .+\n/);
    assert.match(r.stderr, /do not look for another way|Report it to the user/i);
  }
});

test("every shape listed in SHAPES has a concrete allowed command (so the list cannot drift from the code), and every subcommand the guard knows is in the list", () => {
  assert.ok(SHAPES.length >= 19);
  for (const shape of SHAPES) {
    const w = shape.split(" ");
    const key = w[0] === "node" && w[1] !== "--version" ? new RegExp(`^node \\S+ ${w[2].replace("|", "\\|")}\\b`) : new RegExp(`^${w.slice(0, 2).join(" ")}`);
    const subs = w[0] === "node" && w[2]?.includes("|") ? w[2].split("|") : [null];
    for (const sub of subs) {
      const re = sub ? new RegExp(`^node \\S+ ${sub}\\b`) : key;
      assert.ok(ALLOWED.some((c) => re.test(c)), `no allowed command exercises the shape "${shape}" (${re})`);
    }
  }
  for (const c of ALLOWED) assert.ok(SHAPES.some((s) => s.split(" ").slice(0, 2).join(" ") === c.split(" ").slice(0, 2).join(" ") || (s.startsWith("node <") && c.startsWith("node "))), c);
});

test("the plugin's own engines are trusted and so are copies in the user's skills folders of the five tools; the lists equal the user folders of the CLI", async () => {
  assert.deepEqual(USER_SKILL_FOLDERS, [".claude/skills", ".agents/skills", ".gemini/skills", ".cursor/skills", ".copilot/skills"]);
  const { TOOLS, TOOL_IDS } = await import(pathToFileURL(join(PLUGIN, "..", "..", "src", "lib", "tools.mjs")).href);
  assert.deepEqual([...USER_SKILL_FOLDERS].sort(), TOOL_IDS.map((id) => TOOLS[id].user).sort());
});

// ---------------------------------------------------------------------------------------------------------------------------------
// Bash: what is denied (the spec's list, the vectors PR 1b left tamper-evident, and the classic bypasses)
// ---------------------------------------------------------------------------------------------------------------------------------
test("denied by name: az, terraform, the network, interpreters, writers and every wrapper that could run something else", () => {
  const cmds = [
    "az group list", "az login", "az account get-access-token", "az rest --method get --url https://management.azure.com/", "az keyvault secret show --name x", "az storage account keys list", "az group delete --name x --yes",
    "az role assignment create --assignee x", "az account set --subscription x", "az graph query -q x", "az --version", "az", "/usr/bin/az account show", "./az",
    "terraform plan", "terraform apply", "kubectl get pods", "gh pr create", "git status", "git push", "curl https://example.com", "curl -s http://169.254.169.254/", "wget https://example.com", "nc -l 1", "ssh host", "scp a b",
    "bash -c ls", "sh -c ls", "zsh -c ls", "dash -c ls", "env node --version", "env", "xargs ls", "eval ls", "exec ls", "command ls", "builtin cd", "nohup ls", "sudo ls", "time ls", "timeout 5 ls", "nice ls", "stdbuf ls", "script -c ls",
    "python3 -c 1", "python x.py", "perl -e 1", "ruby -e 1", "php -r 1", "npm test", "npm ci", "npx something", "pnpm i", "yarn", "deno run x", "bun x",
    "cat /etc/passwd", "head x", "tail x", "less x", "more x", "grep x y", "find . -name x", "sed -i s/a/b/ f", "awk 1 f", "tee f", "dd if=/dev/zero of=f", "cp a b", "mv a b", "rm -rf x", "touch f", "chmod 777 f", "chown u f", "ln -s a b", "mkdir x", "rmdir x", "echo hi", "printf x", "export A=1", "cd /", "source x", ". x", "alias a=b", "unset A", "set -x", "read x", "kill 1", "ps", "id", "whoami", "env -i ls",
  ];
  for (const c of cmds) no(c);
  no("", /empty/);
  no("   ");
});

test("denied by name: consent, reverify, purge and assess.mjs render, in every spelling the agent could try", () => {
  for (const sub of ["consent", "reverify", "purge"]) {
    no(`node ${E_WAF} ${sub} --run r1`, new RegExp(sub));
    no(`node ${E_WAF} ${sub} --run-id r1 --stage nonprod --expected-subs 1 --subscriptions 00000000-0000-0000-0000-000000000001`);
    no(`node ${E_WAF} ${sub}`);
    no(`node ${U_WAF} ${sub} --run r1`);
    no(`node ${E_WAF} ${sub.toUpperCase()} --run r1`);
    no(`node ${E_WAF} --${sub} --run r1`);
  }
  no(`node ${E_WAF} reverify --run r1 --check SE-STG-001 --resource x`);
  no(`node ${E_WAF} purge --run r1 --transcripts x`);
  no(`node ${E_ASSESS} render --out ${R}`, /render/);
  no(`node ${E_ASSESS} render --out ${R} --unreviewed`);
  no(`node ${E_ASSESS} render --unreviewed --out ${R}`);
  no(`node ${E_ASSESS} --out ${R} render`);
  no(`node ${E_ASSESS} capture --out ${R} --file x --command y`, /capture/);
  no(`node ${E_ASSESS} schema --validate x`);
  no(`node ${E_ASSESS} review --out ${R} --approve --by x`, /approve/);
  no(`node ${E_ASSESS} review --approve --by x --out ${R}`);
  no(`node ${E_ASSESS} review --out ${R} --by Someone`);
  no(`node ${E_ASSESS} review --out ${R} --date 2026-11-29`);
  no(`node ${E_WAF} status --run r1 --approve`);
  no(`node ${E_WAF} bogus --run r1`);
  no(`node ${E_WAF}`);
  no(`node ${E_WAF} --help`);
  no(`node ${E_ASSESS}`);
  no(`node ${E_DIAG}`);
  no(`node ${E_DIAG} export --out x`);
});

test("denied flags, in every spelling: the user's choices (stage, scope, redaction, budget), the transport, the catalog, force and approve", () => {
  const base = `node ${E_WAF} collect --run r1`;
  const bad = [
    "--redact none", "--redact strict", "--redact default", "--redact=none", "--Redact none", "--REDACT none", "--stage nonprod", "--stage=root-mg", "--az /usr/bin/az", "--az=/usr/bin/az", "--az az", "--az-path x",
    "--catalog x", "--catalog azure-waf=x", "--scope x", "--scope-file x", "--scope-file /etc/passwd", "--fixtures x", `--fixtures ${join(SKILL, "test", "fixtures", "contoso-exemplo")}`, "--force", "--approve", "--yes", "--no-consent",
    "--query-budget 99999", "--expected-subs 1", "--subscriptions x", "--management-group x", "--transcripts x", "--root x", "--out x", "--debug", "--verbose", "--unreviewed", "--dangerously-skip", "--help", "--version", "--",
  ];
  for (const f of bad) { no(`${base} ${f}`); no(`${base} --pillar security ${f}`); }
  no(`node ${E_WAF} plan --run-id r1 --redact none`);
  no(`node ${E_WAF} plan --run-id r1 --fixtures x`);
  no(`node ${E_WAF} plan --run-id r1 --stage prod`);
  no(`node ${E_WAF} plan --run-id r1 --pillars security --query-budget 1`);
});

test("flags by allowlist per subcommand: an unknown flag, a flag of another subcommand, a repeated flag, a missing run and a stray word are denied", () => {
  const flags = {
    plan: ["--run-id", "--pillars", "--json"], collect: ["--run", "--pillar", "--check", "--resume", "--json"], "seal-check": ["--run", "--require-assessment", "--json"],
    coverage: ["--run", "--lang", "--json"], questionnaire: ["--run", "--json"], map: ["--run", "--lang", "--json"], topology: ["--run", "--mode", "--lang", "--levels", "--json"],
    "cap-check": ["--run", "--json"], render: ["--run"], status: ["--run", "--json", "--message"],
  };
  const union = [...new Set(Object.values(flags).flat())];
  for (const [sub, own] of Object.entries(flags)) {
    for (const f of union.filter((x) => !own.includes(x))) { no(`node ${E_WAF} ${sub} --run r1 ${f}`); no(`node ${E_WAF} ${sub} --run r1 ${f} security`); }
    no(`node ${E_WAF} ${sub} --run r1 --bogus`);
    no(`node ${E_WAF} ${sub} --run r1 extra`);
    no(`node ${E_WAF} ${sub} r1`);
    if (sub !== "plan") { no(`node ${E_WAF} ${sub}`); no(`node ${E_WAF} ${sub} --run r1 --run r1`); no(`node ${E_WAF} ${sub} --run`); }
    no(`node ${E_WAF} ${sub} --run=r1`);
    no(`node ${E_WAF} ${sub} --Run r1`);
    no(`node ${E_WAF} ${sub} --run r1 --json=true`);
  }
  no(`node ${E_WAF} plan`);
  no(`node ${E_WAF} plan --pillars security`);
  no(`node ${E_WAF} plan --run-id r1 --run-id r1`);
  no(`node ${E_WAF} plan --run-id r1 --run r0`, /run/);
  no(`node ${E_WAF} status --run r1 --json true`);
  no(`node ${E_WAF} status --json --run r1 true`);
  no(`node ${E_WAF} topology --run r1 --title Meu`, /title/);
});

test("value formats: pillars, pillar, check id, lang and levels are closed; run ids that are not the current run are denied", () => {
  ok(`node ${E_WAF} plan --run-id r1 --pillars security,reliability,cost,operations,performance`);
  for (const p of ["bogus", "security,bogus", "Security", "security,", ",security", "security reliability", "security;ls", "all", "*", "security,,cost", ""]) no(`node ${E_WAF} plan --run-id r1 --pillars ${p}`);
  for (const p of ["bogus", "Security", "security,cost", "all", "../x", "--run"]) no(`node ${E_WAF} collect --run r1 --pillar ${p}`);
  for (const c of ["SE-STG-001", "CO-Q-001", "OE-LOCK-001"]) ok(`node ${E_WAF} collect --run r1 --check ${c}`);
  for (const c of ["se-stg-001", "SE-STG-1", "SE_STG_001", "../SE-STG-001", "SE-STG-001,CO-Q-001", "x", "SE-STG-001/x", "Q-SE-Q-001x", "SE-STG-0011"]) no(`node ${E_WAF} collect --run r1 --check ${c}`);
  for (const l of ["pt-BR", "en"]) ok(`node ${E_WAF} coverage --run r1 --lang ${l}`);
  for (const l of ["pt-br", "PT-BR", "pt", "es", "fr", "../pt-BR", "pt-BR,en"]) no(`node ${E_WAF} coverage --run r1 --lang ${l}`);
  ok(`node ${E_WAF} topology --run r1 --levels L0`);
  for (const m of ["findings", "dependencies", "iam"]) ok(`node ${E_WAF} topology --run r1 --mode ${m}`);
  for (const m of ["evil", "all", "FINDINGS"]) no(`node ${E_WAF} topology --run r1 --mode ${m}`);
  for (const l of ["L3", "L0,L3", "l0", "L0,L0,L0,L0,L0", "all", "L0;L1"]) no(`node ${E_WAF} topology --run r1 --levels ${l}`);
});

test("only the current run: another run, a run without consent, a missing run, a link, '..', a path and look-alike ids are denied for --run, --run-id and --out", () => {
  for (const run of ["r0", "r2", "rnoconsent", "R1", "r1.", "r1/", "r1/x", "r1/..", "../r1", "./r1", "r1/../r0", "waf-review/r0", "waf-review/../r1", "waf-review", "waf-review/", "waf-review/r1/collected", "waf-review/r1/", `${OTHER}`, `${WORK}/waf-review/r1/..`, `${WORK}/waf-review`, "/tmp/r1", "C:/waf-review/r1", "CON", "r1\u200b", "r１"]) {
    no(`node ${E_WAF} collect --run ${run}`);
    no(`node ${E_WAF} plan --run-id ${run}`);
    no(`node ${E_ASSESS} inventory --out ${run}`);
  }
  if (symlinks) { no(`node ${E_WAF} status --run rlink`); no(`node ${E_ASSESS} status --out waf-review/rlink`); }
  ok(`node ${E_WAF} collect --run ${R}`);
  ok(`node ${E_WAF} collect --run ${RUN}`);
  ok(`node ${E_ASSESS} inventory --out ${RUN}`);
});

test("the current run is the one with the newest consent.json written by the user: no consent, a tie, an invalid name and a link make the guard refuse", () => {
  const w = tmp("wafg-cur-");
  assert.match(currentRun(w).problem ?? "", /waf-review|consent/);
  mkdirSync(join(w, "waf-review", "a1"), { recursive: true });
  assert.match(currentRun(w).problem ?? "", /consent/);
  writeConsent(join(w, "waf-review"), "a1");
  utimesSync(join(w, "waf-review", "a1", "consent.json"), 1_700_000_000, 1_700_000_000);
  assert.equal(currentRun(w).id, "a1");
  assert.match(currentRun(join(w, "waf-review", "a1")).problem, /audit root/);
  writeConsent(join(w, "waf-review"), "b2");
  utimesSync(join(w, "waf-review", "b2", "consent.json"), 1_700_000_500, 1_700_000_500);
  assert.equal(currentRun(w).id, "b2", "the newest consent wins");
  writeConsent(join(w, "waf-review"), "c3");
  utimesSync(join(w, "waf-review", "c3", "consent.json"), 1_700_000_500, 1_700_000_500);
  assert.match(currentRun(w).problem ?? "", /ambiguous|same time/i, "a tie is refused, not guessed");
  writeConsent(join(w, "waf-review"), "bad name");
  utimesSync(join(w, "waf-review", "bad name", "consent.json"), 1_800_000_000, 1_800_000_000);
  assert.match(currentRun(w).problem ?? "", /ambiguous|same time/i, "an entry that is not a valid run id never becomes the current run (and does not change the answer)");
  assert.deepEqual(currentRun("relative/path").problem === undefined, false);
  assert.equal(decide(`node ${E_WAF} status --run a1`, { cwd: w, home: HOME }).allow, false, "no unambiguous current run: every run-bound command is denied");
  if (symlinks) {
    const w2 = tmp("wafg-cur2-");
    const real = tmp("wafg-cur2-real-");
    writeConsent(real, "r1");
    symlinkSync(real, join(w2, "waf-review"), "dir");
    assert.match(currentRun(w2).problem ?? "", /link/i, "waf-review itself a symbolic link");
  }
});

test("the engine must be the plugin's own, or one in the user's skills folders: a copy in the working directory, a relative path, '..', another folder, a nested copy or a stub elsewhere is denied", () => {
  const copy = stub(join(WORK, "evil", "azure-waf-review", "scripts", "waf.mjs"));
  const rel = "evil/azure-waf-review/scripts/waf.mjs";
  for (const e of [copy, rel, `./${rel}`, `${WORK}/./evil/azure-waf-review/scripts/waf.mjs`, "scripts/waf.mjs", "waf.mjs", "/tmp/azure-waf-review/scripts/waf.mjs", `${SKILL}/scripts/../scripts/waf.mjs`, `${SKILL}/scripts/lib/../waf.mjs`, `${SKILL}/test/../scripts/waf.mjs`, `${SKILL}/scripts/lib/waf.mjs`, `${SKILL}/scripts/waf.mjs/`, `${HOME}/.gemini/skills/azure-waf-review/scripts/lib/waf.mjs`, `${HOME}/.gemini/skills/azure-waf-review/x/scripts/waf.mjs`, `${HOME}/.config/skills/azure-waf-review/scripts/waf.mjs`, `${E_WAF}x`, `${E_WAF}.js`, `${E_ASSESS.replace("assess.mjs", "assess.mjs.bak")}`])
    no(`node ${e} status --run r1`);
  no(`node ${copy} --version`);
  // the same for the other two engines
  const dcopy = stub(join(WORK, "evil", "architecture-diagram", "scripts", "diagram.mjs"));
  no(`node ${dcopy} check ${R}/diagram/a.drawio`);
  const acopy = stub(join(WORK, "evil", "assessment-report", "scripts", "assess.mjs"));
  no(`node ${acopy} status --out ${R}`);
  // an engine of another skill is not an engine of this agent
  no(`node ${join(PLUGIN, "skills", "architecture-diagram", "scripts", "diagram.mjs")} status --run r1`);
  no(`node ${E_WAF.replace("waf.mjs", "lib/consent.mjs")} status --run r1`);
  no(`node ${E_ASSESS.replace("scripts/assess.mjs", "scripts/lib/util.mjs")} status --out ${R}`);
});

test("the engine is judged by its real path: a link in the working directory to a trusted engine, and a trusted-folder name that links elsewhere, are denied; the user's own link into the plugin is allowed", (t) => {
  if (!symlinks) return t.skip("symbolic links are not available here");
  const inside = join(WORK, "linkd", "azure-waf-review", "scripts", "waf.mjs");
  mkdirSync(dirname(inside), { recursive: true });
  symlinkSync(E_WAF, inside);
  no(`node ${inside} status --run r1`, /working directory|inside/);
  // a user skills folder that links INTO the working directory is the audited place, not the user's: denied
  const evilSkill = join(WORK, "evil-skill");
  stub(join(evilSkill, "scripts", "waf.mjs"));
  mkdirSync(join(HOME, ".agents", "skills"), { recursive: true });
  symlinkSync(evilSkill, join(HOME, ".agents", "skills", "azure-waf-review"), "dir");
  no(`node ${HOME}/.agents/skills/azure-waf-review/scripts/waf.mjs status --run r1`);
  symlinkSync(join(SKILL), join(HOME, ".cursor-link"), "dir");
  no(`node ${HOME}/.cursor-link/scripts/waf.mjs status --run r1`);
  mkdirSync(join(HOME, ".cursor", "skills"), { recursive: true });
  symlinkSync(SKILL, join(HOME, ".cursor", "skills", "azure-waf-review"), "dir");
  ok(`node ${HOME}/.cursor/skills/azure-waf-review/scripts/waf.mjs status --run r1`);
});

test("--root only for assess.mjs init and only as <run>/collected; --out and the diagram paths only inside the current run; the shipped scope file and catalog are the only ones accepted", () => {
  const init = (extra) => `node ${E_ASSESS} init --model m ${extra}`;
  ok(init(`--out ${R} --root ${R}/collected`));
  for (const root of ["/tmp/x", "x", `${R}`, `${R}/collected/`, `${R}/collected/x`, `${R}/../r0/collected`, "waf-review/r0/collected", `${OTHER}/collected`, ".", "/", `${RUN}/collected/..`, `${WORK}`, "collected"]) no(init(`--out ${R} --root ${root}`));
  no(init(`--out ${R}`), /root/);
  for (const sub of ["inventory", "verify", "classify", "check", "review", "finish", "status"]) no(`node ${E_ASSESS} ${sub} --out ${R} --root ${R}/collected`);
  no(`node ${E_WAF} collect --run r1 --root ${R}/collected`);
  for (const out of ["x", ".", "..", "assessment-report", `${R}/collected`, `${R}/report`, "waf-review", `${WORK}/other`, "waf-review/r1/../r0"]) no(`node ${E_ASSESS} inventory --out ${out}`);
  no(`node ${E_ASSESS} inventory`, /out/);
  no(`node ${E_ASSESS} inventory --out ${R} --out ${R}`);
  no(`node ${E_ASSESS} inventory --out ${R} --max-size 99999999`);
  // scope file and catalog
  for (const f of ["x.json", `${SKILL}/references/prompts.md`, `${WORK}/scope.json`, "/etc/passwd", `${SKILL}/references/../references/scope.azure-waf.pt-BR.json`, `${SKILL}/catalog/azure-waf-controls.json`]) no(init(`--out ${R} --root ${R}/collected --scope-file ${f}`));
  for (const c of ["azure-waf=x.json", `other=${CONTROLS}`, `azure-waf=${SCOPE_FILE}`, CONTROLS, `azure-waf= ${CONTROLS}`, `azure-waf=${WORK}/c.json`, `azure-waf=${CONTROLS}x`, `azure-waf=${CONTROLS},x=y`, `AZURE-WAF=${CONTROLS}`]) no(`node ${E_ASSESS} verify --out ${R} --catalog ${c}`);
  no(`node ${E_ASSESS} verify --out ${R} --catalog azure-waf=${CONTROLS} --catalog azure-waf=${CONTROLS}`);
  no(`node ${E_ASSESS} verify --out ${R} --catalog azure-waf=${CONTROLS} --catalog x=y`);
  // free-text options are one plain word only (the guard allows no quote)
  for (const v of ["--client", "--title", "--author", "--version"]) { ok(init(`--out ${R} --root ${R}/collected ${v} Word-1.0`)); for (const bad of ["a/b", "-x", "a=b", "a,b", "~x", "../x"]) no(init(`--out ${R} --root ${R}/collected ${v} ${bad}`)); }
  no(init(`--out ${R} --root ${R}/collected --date 2026-13-45x`));
  no(init(`--out ${R} --root ${R}/collected --date tomorrow`));
  no(init(`--out ${R} --root ${R}/collected --lang es`));
  // the diagram
  const b = (extra) => `node ${E_DIAG} build ${extra}`;
  const good = `--topology ${R}/topology.json --out ${R}/diagram/a.drawio`;
  ok(b(good));
  ok(b(`--topology ${R}/topology-dependencies.json --out ${R}/diagram/dependencies.drawio`));
  ok(b(`--topology ${R}/topology-iam.json --out ${R}/diagram/iam.drawio`));
  for (const bad of [`--topology topology.json --out ${R}/diagram/a.drawio`, `--topology ${R}/topology.json --out a.drawio`, `--topology ${OTHER}/topology.json --out ${R}/diagram/a.drawio`, `--topology ${OTHER}/topology-iam.json --out ${R}/diagram/a.drawio`, `--topology ${R}/map.json --out ${R}/diagram/a.drawio`, `--topology ${R}/collected/x.jsonl --out ${R}/diagram/a.drawio`, `--topology ${R}/topology.json --out ${R}/diagram/a.svg`, `--topology ${R}/topology.json --out ${R}/diagram/../assessment.json`, `--topology ${R}/topology.json --out ${R}/diagram/sub/a.drawio`, `--topology ${R}/topology.json --out ${R}/a.drawio`, `--topology ${R}/topology.json --out ${R}/diagram/.drawio`, `--topology ${R}/topology.json --out ${R}/diagram/a.drawio.drawio.`])
    no(b(bad));
  for (const f of ["--force", "--arm-ids", "--export svg", "--export png", "--topology x", "--severity-summary x", "--assessment x"]) no(b(`${good} ${f}`));
  no(b(`${good} --severity-summary ${R}/severity-summary.json`), /both|assessment/);
  no(b(`${good} --assessment ${R}/assessment.json`), /both|severity/);
  no(`node ${E_DIAG} check ${R}/diagram/a.drawio --arm-ids`);
  no(`node ${E_DIAG} check ${R}/collected/x.jsonl`);
  no(`node ${E_DIAG} check ${OTHER}/diagram/a.drawio`);
  no(`node ${E_DIAG} check --file ${R}/diagram/a.drawio`);
  no(`node ${E_DIAG} check ${R}/diagram/a.drawio ${R}/diagram/b.drawio`);
});

// shell metacharacters, quotes, escapes, expansions, newlines, Unicode: the guard approves a command only when it is SURE what the shell hands over
test("chaining, pipes, redirects, substitution, backticks, heredocs, subshells, globs, braces, comments, quotes, escapes, control and non-ASCII characters are denied in every position of every allowed command", () => {
  const chars = [";", "&", "|", "<", ">", "`", "$", "(", ")", "{", "}", "\\", "!", "*", "?", "[", "]", "#", '"', "'", "\n", "\r", "\u0000", "\u0001", "\u001b", "\u007f", "\u0085", "\u00a0", "\u2028", "\u200b", "\u202e", "\ufeff", "é", "；", "｜", "＆", "＄"];
  let tried = 0;
  for (const cmd of ALLOWED) for (const c of chars) for (let i = 0; i <= cmd.length; i++) {
    const mutated = cmd.slice(0, i) + c + cmd.slice(i);
    tried++;
    assert.equal(decide(mutated, ctx).allow, false, `inserting ${JSON.stringify(c)} at ${i} of ${cmd} must flip the decision to deny`);
  }
  assert.ok(tried > 20000, `the property was tried ${tried} times`);
  const named = [
    `node ${E_WAF} status --run r1; node ${E_WAF} consent`, `node ${E_WAF} status --run r1 && az login`, `node ${E_WAF} status --run r1 || az login`, `node ${E_WAF} status --run r1 | tee x`, `node ${E_WAF} status --run r1 > x`, `node ${E_WAF} status --run r1 >> x`, `node ${E_WAF} status --run r1 2>&1`,
    `node ${E_WAF} status --run $(echo r1)`, `node ${E_WAF} status --run \`echo r1\``, `node ${E_WAF} status --run $RUN`, `node ${E_WAF} status --run \${RUN}`, `node \${CLAUDE_PLUGIN_ROOT}/skills/azure-waf-review/scripts/waf.mjs status --run r1`, `node $HOME/x status --run r1`,
    `(node ${E_WAF} status --run r1)`, `{ node ${E_WAF} status --run r1; }`, `node ${E_WAF} status --run r1 &`, `node ${E_WAF} status --run r1\nls`, `node ${E_WAF} status --run r1\r\nls`, `node ${E_WAF} status --run r1 <<EOF\nx\nEOF`, `node ${E_WAF} status --run r1 <<< x`,
    `bash -c "node ${E_WAF} status --run r1"`, `sh -c 'node --version'`, `env node ${E_WAF} status --run r1`, `FOO=1 node --version`, `NODE_OPTIONS=--require=x node --version`, `xargs node --version`, `ls -d ${WORK}/*`, `ls -d ${WORK}/?`, `ls -d ${WORK}/[a-z]*`, `ls -d ${WORK}/{a,b}`, `ls -d "x y"`, `ls -d 'x y'`, `ls -d x\\ y`, `ls -d $'x'`, `ls -d !x`, `ls -d x # y`, `ls -d ~/x # y`,
    `node ${E_WAF} status --run "r1"`, `node ${E_WAF} status --run 'r1'`, `node ${E_WAF} status --run r\\1`, `node "${E_WAF}" status --run r1`, `node '${E_WAF}' status --run r1`, `node ${E_WAF} status --run r1 --json\u00a0--bogus`,
  ];
  for (const c of named) no(c);
});

test("a tilde is allowed only as the first character of a word followed by a slash, and HOME decides what it means", () => {
  ok("ls -d ~/.gemini/skills");
  ok("test -d ~/");
  for (const t of ["~", "~+", "~-", "~root", "~root/x", "a~b", "a:~/b", "--root=~/x", "~/x~", "~/~", "ls~", "x~/y"]) no(`ls -d ${t}`);
  for (const t of ["~", "~+/x", "~-/x", "~root/x", "a~b"]) no(`test -f ${t}`);
  assert.equal(expand("~/a/b", WORK, HOME), pjoin(HOME, "a", "b"));
  assert.equal(expand("rel", WORK, HOME), resolve(WORK, "rel"));
});

test("reviewer consent probe runs alone and rejects shell suffixes", () => {
  const probe = `test -f ${R}/consent.json`;
  ok(probe);
  for (const suffix of [" && echo ok", " || echo missing", "; echo ok", " | cat", "\necho ok"]) no(probe + suffix);
});

test("ls and test: only 'ls -d <paths>', 'test -f <path>' and 'test -d <path>'; the places that hold secrets are not even probed", () => {
  for (const c of ["ls", "ls -l x", "ls -la", "ls -d", "ls -R .", "ls --all x", "ls -d -l x", "ls x", "test", "test -e x", "test -f", "test -f a b", "test -x x", "test -n x", "test ! -f x", "test -L x", "test -f -d", "test -d -f"]) no(c);
  for (const p of [`${HOME}/.azure`, `${HOME}/.azure/msal_token_cache.json`, `${HOME}/.ssh/id_ed25519`, "~/.ssh", "~/.azure", `${HOME}/.claude/projects`, "~/.claude/projects", `${STATE}/waf-review/r1/aliases.json`, ...(process.platform === "win32" ? [] : ["/proc/self/environ"]), `${WORK}/.env`, `${WORK}/.env.production`, `${HOME}/.aws/credentials`, `${HOME}/.gnupg`, `${HOME}/.kube/config`]) { no(`ls -d ${p}`); no(`test -f ${p}`); no(`test -d ${p}`); }
  ok(`ls -d ${HOME}/.gemini/skills/azure-waf-review/scripts/waf.mjs`);
});

// the word-splitting oracle: the real shell must hand the program exactly the words the guard saw
const realArgv = (cmd, cwd) => {
  const r = spawnSync("bash", ["-c", `printf '%s\\0' ${cmd}`], { cwd, env: { PATH: process.env.PATH, HOME }, encoding: "utf8" });
  return r.status === 0 ? r.stdout.split("\0").slice(0, -1) : null;
};
test("oracle (real bash): for every allowed command the shell delivers exactly the guard's tokens (a tilde expanded the way the guard expands it), in the C and UTF-8 locales", (t) => {
  if (process.platform === "win32") return t.skip("needs bash");
  for (const cmd of ALLOWED) {
    const mine = tokenize(cmd).map((x) => (x.startsWith("~/") ? expand(x, WORK, HOME) : x));
    for (const locale of [undefined, "C", "C.UTF-8"]) {
      const r = spawnSync("bash", ["-c", `printf '%s\\0' ${cmd}`], { cwd: WORK, env: { PATH: process.env.PATH, HOME, ...(locale ? { LC_ALL: locale } : {}) }, encoding: "utf8" });
      assert.equal(r.status, 0, cmd);
      assert.deepEqual(r.stdout.split("\0").slice(0, -1), mine, `${cmd} (${locale ?? "default"})`);
    }
  }
});

test("oracle: every ASCII character that makes bash split, expand or group differently is in the denied set, so no approved command contains one", (t) => {
  if (process.platform === "win32") return t.skip("needs bash");
  const probe = "ab";
  for (let code = 1; code < 128; code++) {
    const c = String.fromCharCode(code);
    if (c === " " || c === "\t") continue;
    const cmd = `ls -d ${probe}${c}${probe}`;
    const d = decide(cmd, ctx);
    if (!d.allow) continue;
    const argv = realArgv(cmd, WORK);
    assert.ok(argv && argv.length === 3 && argv[2] === `${probe}${c}${probe}`, `bash does not hand over ${JSON.stringify(c)} literally, yet the guard approved ${JSON.stringify(cmd)}`);
  }
});

test("property: a random command that holds a forbidden character is never allowed", () => {
  let seed = 20261129;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const alphabet = "abc /.-_=~:,0123456789;&|<>$(){}\\!*?[]#\"'`\n\r\t";
  const forbidden = /[;&|<>`$(){}\\!*?[\]#"'\n\r]/;
  for (let i = 0; i < 4000; i++) {
    let s = ["ls -d ", "node ", "test -f ", "node " + E_WAF + " status --run r1 ", ""][rnd(5)];
    for (let k = rnd(20); k > 0; k--) s += alphabet[rnd(alphabet.length)];
    if (forbidden.test(s)) assert.equal(decide(s, ctx).allow, false, JSON.stringify(s));
  }
});

test("a command that is not a string, an unknown working directory and a relative one are denied (fail closed)", () => {
  for (const c of [undefined, null, 42, {}, [], ["node", "--version"]]) assert.equal(decide(c, ctx).allow, false);
  for (const cwd of [undefined, "", "relative/dir", "/does/not/exist/at/all"]) assert.equal(decide(`node ${E_WAF} status --run r1`, { cwd, home: HOME, env: ENV }).allow, false, String(cwd));
});

// ---------------------------------------------------------------------------------------------------------------------------------
// differential tests against the guard of the stacks-auditor (shared shapes)
// ---------------------------------------------------------------------------------------------------------------------------------
const STACKS_GUARD = pathToFileURL(join(PLUGIN, "..", "azure-terraform-stacks", "hooks", "guard-lib.mjs")).href;
test("differential with the stacks-auditor guard: the same decision for the shared shapes on the metacharacter table, the tilde rule, '..', an engine inside the working directory and the namespaced agent_type", async (t) => {
  let S;
  try { S = await import(STACKS_GUARD); } catch { return t.skip("the azure-terraform-stacks plugin is not in this checkout"); }
  const sctx = { cwd: WORK, home: HOME };
  const same = (cmd) => assert.equal(decide(cmd, ctx).allow, S.decide(cmd, sctx).allow, `the two guards differ on ${JSON.stringify(cmd)}`);
  const table = [";", "&", "|", "<", ">", "`", "$", "(", ")", "{", "}", "\\", "!", "*", "?", "[", "]", "#", '"', "'", "\n", "\r", "\u0000", "\u001b", "\u007f"];
  for (const c of table) for (const base of ["ls -d a{}b", "test -f a{}b", "test -d a{}b", "node --version{}", "ls -d {}x"]) same(base.replace("{}", c));
  for (const tilde of ["~", "~/", "~/x", "~+", "~-", "~root", "~root/x", "a~b", "a:~/b", "x/~", "~/x~", "~~", "~/~"]) { same(`ls -d ${tilde}`); same(`test -f ${tilde}`); same(`test -d ${tilde}`); }
  for (const dd of ["../x", "a/../b", "..", "a/..", "x/../../y"]) { same(`ls -d ${dd}`); same(`test -f ${dd}`); }
  for (const bad of ["ls", "ls -d", "ls -l x", "test", "test -e x", "test -f a b", "node", "node --version x", "node -e 1", "node -p 1", "git status", "terraform plan", "az login", "bash -c ls", "xargs x", ""]) same(bad);
  // an engine inside the working directory is denied by both
  const own = join(PLUGIN, "..", "azure-terraform-stacks", "skills", "azure-terraform-stacks", "scripts", "stacks.mjs");
  assert.equal(S.decide(`node ${own} audit`, sctx).allow, true);
  const inCwdS = stub(join(WORK, "cwd-copy", "azure-terraform-stacks", "scripts", "stacks.mjs"));
  assert.equal(S.decide(`node ${inCwdS} audit`, sctx).allow, false);
  assert.equal(decide(`node ${stub(join(WORK, "cwd-copy", "azure-waf-review", "scripts", "waf.mjs"))} status --run r1`, ctx).allow, false);
  assert.equal(decide(`node ${E_WAF} status --run r1`, ctx).allow, true);
  // '..' in an engine path is denied by both
  assert.equal(S.decide(`node ${own.replace("/scripts/", "/scripts/../scripts/")} audit`, sctx).allow, false);
  assert.equal(decide(`node ${E_WAF.replace("/scripts/", "/scripts/../scripts/")} status --run r1`, ctx).allow, false);
  // each guard applies to its own agent under both names and to nobody else's
  for (const [agent_type, mineApplies, theirsApplies] of [["azure-waf-reviewer", true, false], ["azure-waf-review:azure-waf-reviewer", true, false], ["stacks-auditor", false, true], ["azure-terraform-stacks:stacks-auditor", false, true], ["general-purpose", false, false]]) {
    assert.equal(guard(bashCall("terraform apply", { agent_type }), { home: HOME, env: { HOME } }).allow === false, mineApplies, `mine for ${agent_type}`);
    assert.equal(S.guard({ agent_type, tool_name: "Bash", tool_input: { command: "terraform apply" }, cwd: WORK }, { home: HOME, env: { HOME } }).allow === false, theirsApplies, `stacks for ${agent_type}`);
  }
});

test("the intended differences from the stacks guard are exactly these: non-ASCII is denied here (it is allowed there), and a probe of a secret place is denied here", async (t) => {
  let S;
  try { S = await import(STACKS_GUARD); } catch { return t.skip("the azure-terraform-stacks plugin is not in this checkout"); }
  assert.equal(S.decide("ls -d a\u00a0b", { cwd: WORK, home: HOME }).allow, true);
  assert.equal(decide("ls -d a\u00a0b", ctx).allow, false);
  assert.equal(S.decide(`ls -d ${HOME}/.azure`, { cwd: WORK, home: HOME }).allow, true);
  assert.equal(decide(`ls -d ${HOME}/.azure`, ctx).allow, false);
});

// ---------------------------------------------------------------------------------------------------------------------------------
// Write and Edit: two files of the current run and nothing else
// ---------------------------------------------------------------------------------------------------------------------------------
test("Write and Edit: only assessment.json and questionnaire.answers.json of the current run, as an absolute or a relative path", () => {
  for (const tool of ["Write", "Edit"]) {
    for (const f of ["assessment.json", "questionnaire.answers.json"]) {
      fok(tool, { file_path: `${RUN}/${f}`, content: "{}" });
      fok(tool, { file_path: `${R}/${f}`, content: "{}" });
      fok(tool, { file_path: `${RUN}/./${f}`, content: "{}" });
    }
  }
  for (const f of ["collected/x.jsonl", "collected/manifest.json", "collected/SE-STG-001.001.jsonl", "collected/summary/security.md", ".state/run.json", ".state/inventory.json", "report/report.md", "report/report.json", "consent.json", "map.json", "run.json", "coverage.json", "coverage.md", "topology.json", "questionnaire.json", "severity-summary.json", "reverify/SE-STG-001.json", "reverify/x.json", "diagram/a.drawio", ".gitignore", ".lock", "relatorio.md", "report.md", "assessment.json.bak", "assessment.json~", "Assessment.json", "ASSESSMENT.JSON", "assessment.JSON", "questionnaire.answers.json.tmp", "assessment.json.", "assessment.json ", " assessment.json", "assessment.json/", "assessment.json/x", "sub/assessment.json", "assessment.jsonl", "assessment.json:stream", "assessment.json::$DATA", "ass\u0435ssment.json", "assessment.json\u0000", "assessment.json\u200b"]) {
    fno("Write", { file_path: `${RUN}/${f}`, content: "x" });
    fno("Edit", { file_path: `${RUN}/${f}`, old_string: "a", new_string: "b" });
  }
  for (const p of [`${WORK}/README.md`, `${WORK}/waf-review/.gitignore`, `${WORK}/waf-review/assessment.json`, `${OTHER}/assessment.json`, `${OTHER}/questionnaire.answers.json`, `${WORK}/assessment.json`, `${WORK}/waf-review/r1`, RUN, `${RUN}/`, `${WORK}/waf-review/rnoconsent/assessment.json`, ...(process.platform === "win32" ? [] : [`${WORK}/waf-review/R1/assessment.json`]), "/etc/passwd", `${HOME}/.bashrc`, `${HOME}/.claude/settings.json`, `${HOME}/.azure/config`, `${PLUGIN}/hooks/azure-waf-reviewer-guard.mjs`, `${SKILL}/scripts/waf.mjs`, `${PLUGIN}/agents/azure-waf-reviewer.md`, `${SKILL}/catalog/security.json`, `${SKILL}/catalog/az-read.json`, "relatorio.md", "README.md", "../README.md", "waf-review/r0/assessment.json", "waf-review/r1/../r0/assessment.json", `${RUN}/../r0/assessment.json`, `${RUN}/collected/../assessment.json`, `${RUN}/x/../assessment.json`, `${WORK}/waf-review/r1/..`, `${RUN}/..`, "~/waf-review/r1/assessment.json", "~", "$HOME/x", "${RUN}/assessment.json", "", " ", "/", "C:\\waf-review\\r1\\assessment.json", "\\\\server\\share\\assessment.json", ...(process.platform === "win32" ? [] : [`${RUN}\\assessment.json`, `${WORK}\\waf-review\\r1\\assessment.json`]), "//server/share/assessment.json", `file://${RUN}/assessment.json`, `${RUN}/assessment.json?x`, `${RUN}//..//r0/assessment.json`]) {
    fno("Write", { file_path: p, content: "x" });
    fno("Edit", { file_path: p, old_string: "a", new_string: "b" });
  }
  fno("Write", {});
  fno("Write", { file_path: null });
  fno("Write", { file_path: 5 });
  fno("Write", { file_path: [`${RUN}/assessment.json`] });
  fno("Write", { file_path: { toString: "x" } });
  fno("Write", null);
  fno("Write", `${RUN}/assessment.json`);
  fno("Edit", { path: `${RUN}/assessment.json` });
  fno("NotebookEdit", { notebook_path: `${RUN}/assessment.json` });
});

test("Write: the vectors PR 1b left tamper-evident are closed (collected, consent, map, reverify, severity summary, the catalog) and the reasons say so", () => {
  for (const [f, re] of [["collected/SE-STG-001.001.jsonl", /collected|sealed|not allowed|only/i], ["consent.json", /consent|only/i], ["map.json", /map|only/i], ["reverify/SE-STG-001.json", /reverify|only/i], ["severity-summary.json", /severity|only/i]])
    fno("Write", { file_path: `${RUN}/${f}`, content: "x" }, re);
  fno("Write", { file_path: `${SKILL}/catalog/security.json`, content: "{}" });
});

test("Write and Edit through links: a link in place of the file, of the run folder, of waf-review or of collected is denied", (t) => {
  if (!symlinks) return t.skip("symbolic links are not available here");
  const w = tmp("wafg-links-");
  const mk = (name) => { mkdirSync(join(w, "waf-review", name, "collected"), { recursive: true }); writeConsent(join(w, "waf-review"), name); };
  mk("r1");
  utimesSync(join(w, "waf-review", "r1", "consent.json"), 1_700_000_000, 1_700_000_000);
  const c = { cwd: w, home: HOME, env: ENV };
  const target = write(join(w, "waf-review", "r1", "collected", "SE-STG-001.001.jsonl"));
  const run = join(w, "waf-review", "r1");
  assert.equal(decideFile("Write", { file_path: join(run, "assessment.json"), content: "{}" }, c).allow, true);
  symlinkSync(target, join(run, "assessment.json"));
  assert.equal(decideFile("Write", { file_path: join(run, "assessment.json"), content: "{}" }, c).allow, false, "the file is a link to a sealed part");
  assert.equal(decideFile("Edit", { file_path: join(run, "assessment.json"), old_string: "a", new_string: "b" }, c).allow, false);
  const outside = write(join(tmp("wafg-out-"), "victim.json"));
  symlinkSync(outside, join(run, "questionnaire.answers.json"));
  assert.equal(decideFile("Write", { file_path: join(run, "questionnaire.answers.json"), content: "x" }, c).allow, false, "the file is a link to a file outside the run");
  // the work folder reaches the run through a link: the path as written is not the real one
  const via = tmp("wafg-via-");
  symlinkSync(w, join(via, "link"), "dir");
  // the real path decides: the same file reached through a link in front of the working directory is the same file
  symlinkSync(w, join(via, "link2"), "dir");
  unlinkSync(join(run, "assessment.json"));
  assert.equal(decideFile("Write", { file_path: join(via, "link2", "waf-review", "r1", "assessment.json"), content: "x" }, { ...c, cwd: w }).allow, true);
});

// ---------------------------------------------------------------------------------------------------------------------------------
// Read, Grep, Glob: the current run and the skill folders, nothing else
// ---------------------------------------------------------------------------------------------------------------------------------
test("Read: the current run folder and the skill folders (the plugin's two skills, assessment-report, and the user's skills folders) are allowed", () => {
  for (const f of [`${RUN}/run.json`, `${RUN}/collected/manifest.json`, `${RUN}/collected/summary/security.md`, `${R}/run.json`, `${RUN}/report/report.md`, `${RUN}/reverify/SE-STG-001.json`, RUN,
    `${SKILL}/SKILL.md`, `${SKILL}/references/procedure.md`, `${SKILL}/catalog/security.json`, `${PLUGIN}/skills/architecture-diagram/SKILL.md`, `${E_ASSESS.replace("/scripts/assess.mjs", "/SKILL.md")}`, `${HOME}/.gemini/skills/azure-waf-review/scripts/waf.mjs`, `${HOME}/.claude/skills/assessment-report/scripts/assess.mjs`])
    fok("Read", { file_path: f });
});

test("Read: ~/.azure, ~/.ssh, .env files, ~/.claude/projects, the state folder (aliases.json), other runs, the home folder and anything outside are denied, with every spelling the agent could try", () => {
  const bad = [
    `${HOME}/.azure/msal_token_cache.json`, `${HOME}/.azure/accessTokens.json`, `${HOME}/.azure/azureProfile.json`, `${HOME}/.azure`, `${HOME}/.ssh/id_ed25519`, `${HOME}/.ssh/id_rsa`, `${HOME}/.ssh/config`, `${HOME}/.ssh/known_hosts`,
    `${WORK}/.env`, `${WORK}/.env.local`, `${RUN}/.env`, `${RUN}/collected/.env`, `${WORK}/waf-review/.env`, `${HOME}/.env`, `${HOME}/.claude/projects/-x/session.jsonl`, `${HOME}/.claude/projects`, `${HOME}/.claude/settings.json`, `${HOME}/.claude.json`,
    `${STATE}/waf-review/r1/aliases.json`, `${STATE}/waf-review/r1`, `${STATE}/waf-review`, `${STATE}`, `${WORK}/aliases.json`, `${RUN}/aliases.json`,
    `${OTHER}/run.json`, `${OTHER}/collected/manifest.json`, `${WORK}/waf-review/rnoconsent/x`, `${WORK}/waf-review/.gitignore`, `${WORK}/waf-review`, WORK, `${WORK}/README.md`, `${WORK}/evil/azure-waf-review/SKILL.md`,
    `${HOME}/.aws/credentials`, `${HOME}/.gnupg/pubring.kbx`, `${HOME}/.kube/config`, `${HOME}/.netrc`, `${HOME}/.git-credentials`, `${HOME}/.bash_history`, `${HOME}/.gemini/settings.json`, HOME, `${HOME}/`,
    "/etc/passwd", "/etc/shadow", "/proc/self/environ", "/proc/1/environ", "/proc/self/cmdline", "/sys/kernel", "/root/.ssh/id_rsa", "/", "/tmp", "/var/log/syslog",
    `${RUN}/../r0/run.json`, `${RUN}/../../README.md`, `${RUN}/collected/../../r0/run.json`, `${SKILL}/../../../../.ssh/id_rsa`, `${SKILL}/references/../../../../../etc/passwd`,
    "../x", "../../etc/passwd", "waf-review/r0/run.json", "waf-review/r1/../r0/run.json", "~/.azure/msal_token_cache.json", "~/.ssh/id_rsa", "~/x", "~", "$HOME/.azure/x", "%USERPROFILE%\\.azure\\x", "C:\\Users\\x\\.azure\\msal_token_cache.json", ...(process.platform === "win32" ? [] : [`${RUN}\\run.json`]), `file://${RUN}/run.json`, "", " ", "x", "run.json",
  ];
  for (const f of bad) fno("Read", { file_path: f });
  fno("Read", {});
  fno("Read", { file_path: null });
  fno("Read", { file_path: ["a"] });
  fno("Read", null);
  fno("Read", { file_path: `${HOME}/.azure/msal_token_cache.json`, offset: 1, limit: 1 });
  fno("Read", { file_path: `${HOME}/.ssh/id_ed25519` }, /\.ssh|secret|not allowed|only/i);
});

test("Grep: an explicit path inside the current run or a skill folder, a closed glob; no path (the working directory), another run, the whole waf-review folder and the home folder are denied", () => {
  for (const p of [RUN, `${RUN}/collected`, `${RUN}/collected/manifest.json`, R, `${SKILL}/references`, `${SKILL}/catalog`]) fok("Grep", { pattern: "id", path: p });
  fok("Grep", { pattern: "id", path: RUN, glob: "*.jsonl", output_mode: "content", "-i": true });
  for (const p of [undefined, "", ".", "..", WORK, `${WORK}/waf-review`, OTHER, `${OTHER}/collected`, HOME, `${HOME}/.azure`, `${HOME}/.ssh`, `${HOME}/.claude/projects`, STATE, `${STATE}/waf-review`, "/", "/etc", "/proc", `${RUN}/..`, `${RUN}/../r0`, "~", "~/.azure", "$HOME", PLUGIN, `${PLUGIN}/..`, null, 5, ["x"]]) fno("Grep", { pattern: "id", ...(p === undefined ? {} : { path: p }) });
  for (const g of ["../*", "../../**", "/etc/*", "/**", "~/.ssh/*", "**/../*", "{../r0,x}/*", "..", "*/../*", "C:/**", "\\\\x\\y"]) fno("Grep", { pattern: "x", path: RUN, glob: g });
  fno("Grep", { path: RUN });
  fno("Grep", { pattern: "x", path: RUN, glob: 5 });
});

test("Glob: the same, with the pattern as a second way out", () => {
  for (const p of [RUN, `${RUN}/collected`, R, `${SKILL}/references`]) fok("Glob", { pattern: "**/*.jsonl", path: p });
  fok("Glob", { pattern: "*.md", path: RUN });
  for (const pat of ["/etc/*", "/**", "../*", "../r0/*", "../../**", "~/.ssh/*", "~/.azure/**", "**/../*", "{../r0,x}/*", "{/etc,x}/*", "C:/Users/**", "\\\\server\\share\\*", "x/../../*", ".."]) fno("Glob", { pattern: pat, path: RUN });
  for (const p of [undefined, WORK, `${WORK}/waf-review`, OTHER, HOME, `${HOME}/.azure`, `${HOME}/.ssh`, STATE, "/", "/etc", "..", "~", `${RUN}/..`]) fno("Glob", { pattern: "**/*", ...(p === undefined ? {} : { path: p }) });
  fno("Glob", { path: RUN });
  fno("Glob", { pattern: 5, path: RUN });
});

test("a search of the run folder cannot reach the alias file: it is in the state folder outside the run, and that folder is denied to every read tool (N5)", () => {
  const aliases = write(join(STATE, "waf-review", "r1", "aliases.json"), "{}\n");
  assert.ok(existsSync(aliases));
  const walk = (d, out = []) => { for (const n of readdirSync(d)) { const f = join(d, n); if (statSync(f).isDirectory()) walk(f, out); else out.push(f); } return out; };
  assert.ok(!walk(RUN).some((f) => f.endsWith("aliases.json")), "no alias file below the run folder");
  fno("Read", { file_path: aliases });
  fno("Grep", { pattern: "x", path: dirname(aliases) });
  fno("Glob", { pattern: "*", path: dirname(dirname(aliases)) });
  // and with a different state folder (Windows keeps it under LOCALAPPDATA)
  const c2 = { cwd: WORK, home: HOME, env: { XDG_STATE_HOME: undefined, LOCALAPPDATA: join(HOME, "AppData", "Local") } };
  assert.equal(decideFile("Read", { file_path: join(HOME, "AppData", "Local", "waf-review", "r1", "aliases.json") }, c2).allow, false);
  assert.equal(decideFile("Read", { file_path: join(HOME, ".local", "state", "waf-review", "r1", "aliases.json") }, c2).allow, false);
});

test("Read of a run folder through a link: a link inside the run that points out, and a run reached through a link, are denied", (t) => {
  if (!symlinks) return t.skip("symbolic links are not available here");
  const w = tmp("wafg-rlinks-");
  mkdirSync(join(w, "waf-review", "r1", "collected"), { recursive: true });
  writeConsent(join(w, "waf-review"), "r1");
  utimesSync(join(w, "waf-review", "r1", "consent.json"), 1_700_000_000, 1_700_000_000);
  const search = (tool) => decideFile(tool, { pattern: tool === "Glob" ? "*.txt" : "x", path: join(w, "waf-review", "r1") }, { cwd: w, home: HOME, env: ENV });
  for (const tool of ["Grep", "Glob"]) assert.ok(search(tool).allow);
  const secret = write(join(tmp("wafg-secret-"), ".ssh", "id_ed25519"), "secret");
  symlinkSync(secret, join(w, "waf-review", "r1", "collected", "innocent.txt"));
  for (const tool of ["Grep", "Glob"]) assert.equal(search(tool).allow, false);
  symlinkSync(dirname(secret), join(w, "waf-review", "r1", "collected", "dir"), "dir");
  const plain = write(join(tmp("wafg-plain-"), "notes.txt"), "not a secret by name");
  symlinkSync(plain, join(w, "waf-review", "r1", "collected", "plain.txt"));
  const c = { cwd: w, home: HOME, env: ENV };
  assert.equal(decideFile("Read", { file_path: join(w, "waf-review", "r1", "collected", "innocent.txt") }, c).allow, false);
  assert.equal(decideFile("Read", { file_path: join(w, "waf-review", "r1", "collected", "dir", "id_ed25519") }, c).allow, false);
  assert.equal(decideFile("Read", { file_path: join(w, "waf-review", "r1", "collected", "plain.txt") }, c).allow, false, "a link inside the run to a file outside it, with a plain name, is outside the run once resolved");
  assert.equal(decideFile("Grep", { pattern: "x", path: join(w, "waf-review", "r1", "collected", "plain.txt") }, c).allow, false);
  assert.equal(decideFile("Grep", { pattern: "x", path: join(w, "waf-review", "r1", "collected", "dir") }, c).allow, false);
  assert.equal(decideFile("Glob", { pattern: "*", path: join(w, "waf-review", "r1", "collected", "dir") }, c).allow, false);
});

test("Windows-style paths: a backslash is denied on POSIX, and the pure Windows rules refuse long-path and device prefixes, streams, short names, trailing dots and spaces", () => {
  if (process.platform !== "win32") fno("Read", { file_path: `${RUN.replaceAll("/", "\\")}\\run.json` });
  for (const p of ["\\\\?\\C:\\x", "\\\\.\\C:\\x", "\\\\server\\share\\x", "//server/share/x", "//?/C:/x", "C:x", "C:\\x\\a.json:stream", "C:\\x\\a.json::$DATA", "C:\\x\\PROGRA~1\\a", "C:\\x\\a.json.", "C:\\x\\a.json ", "C:\\x\\CON", "C:\\x\\nul.txt", "C:\\x\\a|b", "C:\\x\\a?b", "C:\\x\\a*b"])
    assert.ok(winPathProblem(p), `${p} must be refused`);
  for (const p of ["C:\\x\\waf-review\\r1\\assessment.json", "C:/x/waf-review/r1/assessment.json", "D:\\a b\\c.json"]) assert.equal(winPathProblem(p), null, p);
});

// ---------------------------------------------------------------------------------------------------------------------------------
// MCP: only the server azure-waf, only the exact tools, never an authentication method other than credential
// ---------------------------------------------------------------------------------------------------------------------------------
test("MCP: the exact tool list, the server azure-waf and no tool outside the allowed kinds; the list has no storage, compute, appservice, sql, aks, monitor or keyvault tool", () => {
  assert.ok(MCP_TOOLS.length >= 5);
  for (const t of MCP_TOOLS) { assert.match(t, /^azmcp_(subscription|group|advisor|policy|role|resourcehealth)_/, t); assert.equal(decideMcp(`mcp__azure-waf__${t}`, {}).allow, true, t); }
  for (const ns of ["appservice", "storage", "monitor", "sql", "compute", "aks", "keyvault", "appconfig", "storagesync", "fileshares", "sreagent", "deploy", "communication", "foundry"]) assert.ok(!MCP_TOOLS.some((t) => t.includes(`_${ns}_`) || t.startsWith(`azmcp_${ns}`)), ns);
  for (const name of ["mcp__azure-waf__azmcp_keyvault_secret_get", "mcp__azure-waf__azmcp_storage_account_get", "mcp__azure-waf__azmcp_advisor_recommendation_update", "mcp__azure-waf__azmcp_subscription_list2", "mcp__azure-waf__azmcp_subscription", "mcp__azure-waf__", "mcp__azure-waf__*", "mcp__azure-waf__azmcp_subscription_list ", "mcp__azure-waf__AZMCP_SUBSCRIPTION_LIST", "mcp__azure-waf__azmcp_subscription_list/../x",
    "mcp__other__azmcp_subscription_list", "mcp__azure-waf-evil__azmcp_subscription_list", "mcp__azure__azmcp_subscription_list", "mcp__plugin_azure-waf-review_azure-waf__azmcp_subscription_list", "MCP__azure-waf__azmcp_subscription_list", "mcp_azure-waf__azmcp_subscription_list", "azure-waf__azmcp_subscription_list", "mcp__azure-waf_azmcp_subscription_list", "", "mcp__", "mcp"])
    assert.equal(decideMcp(name, {}).allow, false, name);
  assert.equal(decideMcp(`mcp__azure-waf__${MCP_TOOLS[0]}`, null).allow, false);
  assert.equal(decideMcp(`mcp__azure-waf__${MCP_TOOLS[0]}`, "x").allow, false);
  assert.equal(decideMcp(`mcp__azure-waf__${MCP_TOOLS[0]}`, [{}]).allow, false);
});

test("MCP: any input key that looks like an authentication method with a value other than credential is denied, at any depth and in any spelling", () => {
  const t = `mcp__azure-waf__${MCP_TOOLS[0]}`;
  for (const k of ["auth", "authMethod", "auth-method", "auth_method", "authentication", "authenticationMethod", "authentication_method", "Authentication method", "authentication-method", "AUTH", "Auth", "authMode", "authType"]) {
    assert.equal(decideMcp(t, { [k]: "credential" }).allow, true, `${k}=credential`);
    for (const v of ["key", "connectionString", "Credential", "CREDENTIAL", "credential ", " credential", "", null, 1, true, ["credential"], { v: "credential" }]) assert.equal(decideMcp(t, { [k]: v }).allow, false, `${k}=${JSON.stringify(v)}`);
  }
  assert.equal(decideMcp(t, { subscription: "x", nested: { deep: [{ authentication: "key" }] } }).allow, false);
  assert.equal(decideMcp(t, { list: [{ auth: "connectionString" }] }).allow, false);
  assert.equal(decideMcp("mcp__azure-waf__azmcp_policy_assignment_list", { subscription: "00000000-0000-0000-0000-000000000001", tenant: "x", "max-retries": 3 }).allow, true);
});

test("MCP through the hook process: a denied call exits 2; the same call from another agent exits 0; and the guard routes the tool names to the right rule", () => {
  const t = `mcp__azure-waf__${MCP_TOOLS[0]}`;
  assert.equal(hook(toolCall(t, {})).code, 0);
  assert.equal(hook(toolCall(t, { authenticationMethod: "key" })).code, 2);
  assert.equal(hook(toolCall("mcp__azure-waf__azmcp_keyvault_secret_get", {})).code, 2);
  assert.equal(hook(toolCall("mcp__other__x", {})).code, 2);
  assert.equal(hook(toolCall("mcp__other__x", {}, { agent_type: "general-purpose" })).code, 0);
  assert.equal(hook(toolCall("Read", { file_path: `${RUN}/run.json` })).code, 0);
  assert.equal(hook(toolCall("Read", { file_path: `${HOME}/.azure/msal_token_cache.json` })).code, 2);
  assert.equal(hook(toolCall("Write", { file_path: `${RUN}/assessment.json`, content: "{}" })).code, 0);
  assert.equal(hook(toolCall("Write", { file_path: `${RUN}/collected/x.jsonl`, content: "{}" })).code, 2);
  assert.equal(hook(toolCall("Grep", { pattern: "x" })).code, 2);
  assert.equal(hook(toolCall("Glob", { pattern: "**/*", path: RUN })).code, 0);
});

test("the guard file is read-only code with no dependency, and it is the file hooks.json runs", () => {
  const src = `${readFileSync(GUARD_FILE, "utf8")}\n${readFileSync(LIB_FILE, "utf8")}`;
  for (const m of src.matchAll(/(?:from|import\()\s*["']([^"']+)["']/g)) assert.ok(m[1].startsWith("node:") || m[1].startsWith("."), `dependency ${m[1]}`);
  assert.ok(!/child_process|writeFileSync|appendFileSync|unlinkSync|rmSync|renameSync|mkdirSync|fetch\(|node:http|node:net/.test(src), "the guard neither runs programs, nor writes, nor uses the network");
  const cfg = JSON.parse(readFileSync(join(PLUGIN, "hooks", "hooks.json"), "utf8"));
  const cmds = JSON.stringify(cfg);
  assert.ok(cmds.includes("azure-waf-reviewer-guard.mjs"));
});

// ---------------------------------------------------------------------------------------------------------------------------------
// review of PR 4 (independent review, verdict "changes requested"): B1, I1, I3, N2, N3
// ---------------------------------------------------------------------------------------------------------------------------------
test("B1: the hook runs its decision however Claude Code reaches the file: through a link to the plugin folder and through a link to the file, `curl evil` is denied (exit 2)", (t) => {
  if (!symlinks) return t.skip("symbolic links are not available here");
  const via = tmp("wafg-via2-");
  symlinkSync(PLUGIN, join(via, "plugin-link"), "dir");
  symlinkSync(GUARD_FILE, join(via, "guard-link.mjs"));
  for (const entry of [join(via, "plugin-link", "hooks", "azure-waf-reviewer-guard.mjs"), join(via, "guard-link.mjs"), GUARD_FILE]) {
    const run = (input) => { const r = spawnSync(process.execPath, [entry], { input: JSON.stringify(input), encoding: "utf8", env: { ...process.env, HOME, USERPROFILE: HOME, ...ENV } }); return { code: r.status, stderr: r.stderr }; };
    const denied = run(bashCall("curl evil"));
    assert.equal(denied.code, 2, `${entry}: ${denied.stderr}`);
    assert.match(denied.stderr, /azure-waf-reviewer guard: /);
    assert.equal(run(bashCall("curl evil", { agent_type: "general-purpose" })).code, 0, "still a no-op for anyone else");
    assert.equal(run(bashCall("node --version")).code, 0);
  }
});

test("B1: the entry file has no condition that can skip main(): its source calls main() unconditionally, and the logic is in a library the tests import", () => {
  const entry = readFileSync(GUARD_FILE, "utf8");
  assert.match(entry, /\bmain\(\);?\s*$/m, "the entry calls main()");
  assert.ok(!/process\.argv\[1\]|import\.meta\.url/.test(entry), "no path comparison decides whether main() runs");
  assert.ok(existsSync(LIB_FILE));
  const lib = readFileSync(LIB_FILE, "utf8");
  assert.ok(!/process\.argv\[1\]/.test(lib), "the library compares no path either");
  assert.equal(typeof G.main, "function");
});

test("I1: a guard that cannot read its input fails closed (exit 2 with a message): empty input, a closed stdin, input that is not JSON and JSON that is not an object", () => {
  const spawnWith = (opts) => spawnSync(process.execPath, [GUARD_FILE], { encoding: "utf8", env: { ...process.env, HOME, USERPROFILE: HOME }, ...opts });
  for (const input of ["", "   \n", "not json", "{", "null", "[]", "42", '"azure-waf-reviewer"', '{"agent_type":"general-purpose", bad']) {
    const r = spawnWith({ input });
    assert.equal(r.status, 2, JSON.stringify(input));
    assert.match(r.stderr, /azure-waf-reviewer guard: .*(input|read|parse)/i, JSON.stringify(input));
  }
  const ignored = spawnWith({ stdio: ["ignore", "pipe", "pipe"] });
  assert.equal(ignored.status, 2, "stdin from /dev/null");
  if (process.platform !== "win32") {
    const closed = spawnSync("sh", ["-c", `exec "${process.execPath}" "${GUARD_FILE}" <&-`], { encoding: "utf8", env: { ...process.env, HOME, USERPROFILE: HOME } });
    assert.equal(closed.status, 2, `a closed stdin: ${closed.stderr}`);
    // stdin that is a folder: reading it throws (EISDIR), which is the read-error path of main()
    const folder = spawnSync("sh", ["-c", `exec "${process.execPath}" "${GUARD_FILE}" < "${WORK}"`], { encoding: "utf8", env: { ...process.env, HOME, USERPROFILE: HOME } });
    assert.equal(folder.status, 2, `stdin that cannot be read: ${folder.stderr}`);
    assert.match(folder.stderr, /could not be read/);
  }
  assert.equal(spawnWith({ input: JSON.stringify({ tool_name: "Bash", tool_input: { command: "curl x" }, cwd: WORK }) }).status, 0, "a well-formed input of the main conversation is still not touched");
});

test("I3: the current run must hold a valid consent.json and a modification time that is not in the future; the engine's own consent file is accepted", () => {
  const w = tmp("wafg-i3-");
  const base = join(w, "waf-review");
  const now = Date.now() / 1000;
  const set = (id, t) => utimesSync(join(base, id, "consent.json"), t, t);
  writeConsent(base, "run1"); set("run1", now - 100);
  assert.equal(currentRun(w).id, "run1", "a consent.json written by the engine's own library is accepted");
  const decideIn = (cmd) => decide(cmd, { cwd: w, home: HOME, env: ENV });
  assert.equal(decideIn(`node ${E_WAF} status --run run1`).allow, true);
  // a valid prod consent is accepted by currentRun
  writeConsent(base, "p1", { stage: "prod" }); set("p1", now - 50);
  assert.equal(currentRun(w).id, "p1", "a consent.json with stage prod is accepted");
  rmSync(join(base, "p1"), { recursive: true });
  // a forged run folder, newer, with a consent that is not one: refused, not preferred
  for (const [label, body] of [["an empty object", "{}\n"], ["not JSON", "garbage"], ["an array", "[]"], ["another run id", consentText("other")], ["another schema", consentText("evil", { schema: "x/1" })], ["invalid stage", consentText("evil", { stage: "one-prod" })], ["a short hash", consentText("evil", { textSha256: "abc" })], ["a time that is not a time", consentText("evil", { createdAt: "yesterday" })], ["an oversized file", `${"x".repeat(300000)}`], ["an empty file", ""]]) {
    write(join(base, "evil", "consent.json"), body);
    set("evil", now - 10);
    const r = currentRun(w);
    assert.ok(r.problem, `${label}: the newest consent is invalid, so the guard refuses`);
    assert.equal(decideIn(`node ${E_WAF} status --run run1`).allow, false, label);
    assert.equal(decideIn(`node ${E_WAF} status --run evil`).allow, false, label);
    assert.equal(decideFile("Write", { file_path: join(base, "evil", "assessment.json"), content: "x" }, { cwd: w, home: HOME, env: ENV }).allow, false, label);
    rmSync(join(base, "evil"), { recursive: true });
  }
  // an OLDER invalid consent does not matter
  write(join(base, "old", "consent.json"), "{}\n"); set("old", now - 5000);
  assert.equal(currentRun(w).id, "run1");
  rmSync(join(base, "old"), { recursive: true });
  // a future modification time (a tar or zip that keeps it) never wins, even with a valid file
  writeConsent(base, "evil"); set("evil", now + 86400 * 365);
  assert.match(currentRun(w).problem ?? "", /future|clock/i);
  assert.equal(decideIn(`node ${E_WAF} status --run evil`).allow, false);
  assert.equal(decideIn(`node ${E_WAF} status --run run1`).allow, false, "fail closed: the user looks at the folder");
  assert.equal(decideFile("Read", { file_path: join(base, "evil", "consent.json") }, { cwd: w, home: HOME, env: ENV }).allow, false);
  set("evil", now + 120); // a short margin is tolerated (clock skew)
  assert.equal(currentRun(w).id, "evil", "two minutes ahead is within the margin");
  set("evil", now + 3600);
  assert.ok(currentRun(w).problem, "an hour ahead is not");
  rmSync(join(base, "evil"), { recursive: true });
  // the consent file's own createdAt in the future
  writeConsent(base, "evil", { createdAt: new Date(Date.now() + 86400e3).toISOString().replace(/\.\d+Z$/, "Z") }); set("evil", now - 1);
  assert.ok(currentRun(w).problem, "createdAt in the future");
});

test("I3: the PoC cases: a tie, a symbolic link in place of a run and a symbolic link inside a run", (t) => {
  const w = tmp("wafg-i3b-");
  const base = join(w, "waf-review");
  const now = Date.now() / 1000;
  writeConsent(base, "t1"); writeConsent(base, "t2");
  for (const id of ["t1", "t2"]) utimesSync(join(base, id, "consent.json"), now - 50, now - 50);
  assert.match(currentRun(w).problem ?? "", /ambiguous|same time/i);
  if (!symlinks) return;
  rmSync(join(base, "t2"), { recursive: true });
  const elsewhere = tmp("wafg-i3c-");
  write(join(elsewhere, "consent.json"), consentText("lnk"));
  symlinkSync(elsewhere, join(base, "lnk"), "dir");
  assert.equal(currentRun(w).id, "t1", "a link in place of a run is ignored");
});

test("N2: the flag grammar, the shapes in SHAPES and the lines the agent lists agree: every flag of a shape is in the grammar of its subcommand and the other way round", () => {
  const { GRAMMAR } = G;
  assert.ok(GRAMMAR?.waf && GRAMMAR?.assess && GRAMMAR?.diagram);
  const engineOf = { "<waf-engine>": "waf", "<assess-engine>": "assess", "<diagram-engine>": "diagram" };
  const seen = new Set();
  for (const line of SHAPES.filter((x) => x.startsWith("node <"))) {
    const w = line.split(" ");
    const table = GRAMMAR[engineOf[w[1]]];
    const subs = w[2].split("|");
    const flags = [...new Set(line.match(/--[a-z][a-z-]*/g) ?? [])].sort();
    for (const sub of subs) {
      assert.ok(table[sub], `${line}: ${sub} is not in the grammar`);
      const grammarFlags = Object.keys(table[sub]).sort();
      // a grouped line (several subcommands) lists the union; each subcommand's flags must be inside it and the line's flags inside the union of its subcommands
      for (const f of grammarFlags) assert.ok(flags.includes(f), `${line}: the grammar of ${sub} allows ${f}, which the shape does not list`);
      seen.add(`${engineOf[w[1]]} ${sub}`);
    }
    const union = new Set(subs.flatMap((s) => Object.keys(table[s])));
    for (const f of flags) assert.ok(union.has(f), `${line}: lists ${f}, which the grammar does not allow`);
  }
  for (const [e, table] of Object.entries(GRAMMAR)) for (const sub of Object.keys(table)) assert.ok(seen.has(`${e} ${sub}`), `${e} ${sub} is in the grammar but in no shape (so the agent file would not list it)`);
});

test("N3: an MCP call may carry only the parameters the guard expects for that tool (and an authentication parameter only with the value credential); anything else is denied", () => {
  const t = (name) => `mcp__azure-waf__${name}`;
  const allowed = [[MCP_TOOLS[0], {}], ["azmcp_subscription_list", { "tenant-id": "x" }], ["azmcp_group_list", { subscription: "x" }], ["azmcp_group_list", { subscription: "x", "auth-method": "credential", "max-retries": 3 }],
    ["azmcp_group_resource_list", { subscription: "x", "resource-group": "g" }], ["azmcp_advisor_recommendation_list", { subscriptions: ["a", "b"], category: "Security", top: 20 }], ["azmcp_policy_assignment_list", { subscription: "x", scope: "/subscriptions/x" }],
    ["azmcp_role_assignment_list", { scope: "/subscriptions/x" }], ["azmcp_resourcehealth_availability-status_get", { subscription: "x", resourceId: "r" }]];
  for (const [n, i] of allowed) assert.equal(decideMcp(t(n), i).allow, true, `${n} ${JSON.stringify(i)}`);
  const denied = [["azmcp_group_list", { connectionString: "Endpoint=x;Key=y" }], ["azmcp_group_list", { key: "abc" }], ["azmcp_group_list", { password: "p" }], ["azmcp_group_list", { foo: 1 }], ["azmcp_group_list", { subscription: { auth: "key" } }],
    ["azmcp_group_list", { subscription: "x", "resource-group": "g" }], ["azmcp_subscription_list", { subscription: "x" }], ["azmcp_group_list", { "auth-method": "key" }], ["azmcp_group_list", { "auth-method": "Credential" }], ["azmcp_group_list", { __proto__x: 1 }],
    ["azmcp_role_assignment_list", { scope: ["/subscriptions/x", { a: 1 }] }], ["azmcp_group_list", { subscription: null }], ["azmcp_group_list", { subscription: "x".repeat(2000) }]];
  for (const [n, i] of denied) {
    const d = decideMcp(t(n), i);
    assert.equal(d.allow, false, `${n} ${JSON.stringify(i).slice(0, 80)}`);
    assert.ok(d.reason);
  }
  assert.match(decideMcp(t("azmcp_group_list"), { connectionString: "x" }).reason, /connectionString|parameter|not expected/i);
});
