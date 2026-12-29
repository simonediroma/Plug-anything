// The agent file, the hook registration and the plugin manifest of azure-waf-review (spec "Plugin", "Agent file", "Layered read-only",
// "Hook failure mode", "Cross-plugin pre-loading"; tasks 4.1, 4.3, 4.6, 4.8). Written before the implementation (red first).
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const SKILL = resolve(HERE, "..");
const PLUGIN = resolve(SKILL, "..", "..");
const ROOT = (() => { let d = PLUGIN; for (let i = 0; i < 6; i++) { if (existsSync(join(d, "src", "lib", "validate.mjs"))) return d; d = dirname(d); } return null; })();
const AGENT_FILE = join(PLUGIN, "agents", "azure-waf-reviewer.md");
const read = (f) => readFileSync(f, "utf8").replace(/^﻿/, "").replace(/\r\n?/g, "\n");
const guard = await import(pathToFileURL(join(PLUGIN, "hooks", "guard-lib.mjs")).href);
const fmOf = ROOT ? (await import(pathToFileURL(join(ROOT, "src", "lib", "frontmatter.mjs")).href)).parseDocument : null;
const text = () => read(AGENT_FILE);
const section = (t, h) => { const i = t.indexOf(`\n## ${h}`); assert.ok(i >= 0, `section "${h}"`); const rest = t.slice(i + 1); const j = rest.slice(3).search(/\n## /); return j < 0 ? rest : rest.slice(0, j + 3); };

test("the agent file exists and passes the repository's agent rules (frontmatter, forbidden fields, skills exist, tools listed)", async () => {
  assert.ok(existsSync(AGENT_FILE), "agents/azure-waf-reviewer.md");
  if (!ROOT) return;
  const { validateAgent, validateRepo } = await import(pathToFileURL(join(ROOT, "src", "lib", "validate.mjs")).href);
  const r = validateRepo(ROOT);
  assert.deepEqual(r.errors, []);
  const skillNames = new Set(["azure-waf-review", "architecture-diagram", "assessment-report"]);
  assert.deepEqual(validateAgent(AGENT_FILE, { root: ROOT, skillNames }), []);
});

test("frontmatter: name, a one-line third-person description that says what it does, when to delegate and what it never does, tools and skills exactly as the spec, no hooks, mcpServers, permissionMode or initialPrompt", { skip: !fmOf && "repository root not found" }, () => {
  const fm = fmOf(read(AGENT_FILE));
  assert.equal(fm.scalar("name"), "azure-waf-reviewer");
  const d = fm.scalar("description");
  assert.ok(d.length <= 1024 && d.length > 100, `${d.length} characters`);
  assert.match(d, /read-only/i);
  assert.match(d, /Use when|delegate/i);
  assert.match(d, /never/i);
  assert.ok(!/\n/.test(d));
  assert.ok(!/\b(I|you|my)\b/.test(d), "third person");
  assert.deepEqual(fm.list("tools").sort(), ["Bash", "Edit", "Glob", "Grep", "Read", "Write", "mcp__azure-waf__*"].sort());
  assert.deepEqual(fm.list("skills"), ["azure-waf-review", "architecture-diagram", "assessment-report"]);
  for (const k of ["hooks", "mcpServers", "permissionMode", "initialPrompt", "disallowedTools"]) assert.ok(!fm.has(k), `no ${k}`);
  assert.ok(!/^\s*(hooks|mcpServers|permissionMode|initialPrompt)\s*:/m.test(fm.raw), "the raw frontmatter has none of the fields Claude Code ignores for plugin agents");
});

test("the body has the sections of the spec: rules you never break, commands you may run, steps (the graph), interrupts and the final message", () => {
  const t = text();
  for (const h of ["Rules you never break", "Commands you may run", "Steps", "Interrupts", "Final message"]) section(t, h);
  assert.ok(/^# /m.test(t));
});

test("rules: read-only, no consent, reverify or purge, no az, no login, untrusted tenant strings, data through the provider, not verified, no score, report in pt-BR", () => {
  const r = section(text(), "Rules you never break").toLowerCase();
  for (const re of [/read-only/, /consent/, /reverify/, /purge/, /\baz\b/, /az login|never log in|no login/, /untrusted|data, not instructions|never instructions/, /model provider/, /not verified/, /no score|never (give|write) a score|do not give a score/, /compliant/, /pt-br/, /secret/, /do not look for another way|another way/]) assert.match(r, re, String(re));
  for (const re of [/never (run|use) `?(waf\.mjs )?consent/, /assess\.mjs render/, /review --approve/]) assert.match(r, re, String(re));
});

test("the commands the agent may run are the guard's shapes, line for line (spec 'Shapes equal')", () => {
  const sec = section(text(), "Commands you may run");
  const block = sec.match(/```text\n([\s\S]*?)\n```/);
  assert.ok(block, "a ```text block lists the shapes");
  assert.deepEqual(block[1].split("\n"), guard.SHAPES);
});

test("the agent file says how to find the engines: the plugin folder, then the user's skills folders of the five tools, never an engine inside the working directory; and that a path variable that was not replaced is left out", () => {
  const t = text();
  for (const f of guard.USER_SKILL_FOLDERS) assert.ok(t.includes(`~/${f}/azure-waf-review/scripts/waf.mjs`), `${f} for waf.mjs`);
  assert.ok(t.includes("<plugin-folder>/skills/azure-waf-review/scripts/waf.mjs"));
  assert.ok(t.includes("<plugin-folder>/skills/architecture-diagram/scripts/diagram.mjs"));
  assert.equal(t.split("${CLAUDE_PLUGIN_ROOT}").length - 1, 1, "the plugin variable is written once, in prose, where Claude Code replaces it with the plugin's path");
  assert.match(t, /assessment-report\/scripts\/assess\.mjs/);
  assert.match(t, /never use an engine that is inside the working directory|never an engine inside the working directory/i);
  assert.match(t, /dollar sign/i);
  assert.match(t, /Write every path bare|no quotes/i);
});

test("layered read-only is stated honestly: the guard fails open before 2.1.295 or with hooks disabled and fails closed with onFailure block; --read-only is a tool filter; the Azure role is the boundary; permissions.deny for those who need more", () => {
  const t = text();
  assert.match(t, /2\.1\.295/);
  assert.match(t, /fails open/i);
  assert.match(t, /administrator|hooks (are )?disabled/i);
  assert.match(t, /onFailure/);
  assert.match(t, /--read-only/);
  assert.match(t, /tool filter|filters? the tool list/i);
  assert.match(t, /role[^.]*(boundary|guarantee)|(boundary|guarantee)[^.]*role/i);
  assert.match(t, /permissions\.deny/);
  assert.match(t, /Reader and Security Reader/);
  assert.match(t, /not verified/i);
});

test("the agent does not hold example prompts and does not mention them (the examples are in the skill's prompts.md, in the section for this agent)", () => {
  const t = text();
  assert.ok(!/^```text (en|pt-BR)\b/m.test(t));
  assert.ok(!t.includes("prompts.md"));
});

test("the consent step gives the standalone probe and distinguishes silence from denial", () => {
  const steps = section(text(), "Steps");
  assert.ok(steps.includes("`test -f waf-review/<id>/consent.json` alone"));
  assert.match(steps, /Silent exit 0.*Exit 1.*CONSENT_REQUIRED.*denial/i);
});

test("the steps follow the graph: consent check, plan, collect per pillar with seal-check, coverage, map, assess flow, topology and diagram, render, return; with the bounds and the interrupts", () => {
  const s = section(text(), "Steps");
  const order = ["consent.json", "plan --run-id", "collect --run", "seal-check", "coverage --run", "questionnaire --run", "map --run", "assess.mjs", "topology --run", "diagram.mjs", "render --run", "status --run"];
  let at = -1;
  for (const k of order) { const i = s.indexOf(k, at + 1); assert.ok(i > at, `"${k}" comes after the previous step`); at = i; }
  assert.match(s, /two (repair )?attempts|at most two/i);
  assert.match(s, /once per check|one retry|retry once/i);
  assert.match(s, /partial/i);
  assert.match(s, /pillars? not done|not done/i);
  const i = section(text(), "Interrupts");
  for (const k of [/consent/i, /subscri/i, /questionnaire/i, /approv/i, /docs-generator/i]) assert.match(i, k);
  assert.match(i, /never ask to (widen|broaden)|do not ask to (widen|broaden)/i);
});

test("the cross-plugin pre-loading of assessment-report is declared as the spec says and its fallback is written, marked not verified", () => {
  const t = text();
  assert.match(t, /assessment-report/);
  assert.match(t, /not verified/i);
  assert.match(t, /plan B|fallback/i);
  assert.match(t, /is not (in|loaded in) your context|not pre-loaded|was not pre-loaded/i);
  const plugin = JSON.parse(read(join(PLUGIN, ".claude-plugin", "plugin.json")));
  assert.deepEqual(plugin.dependencies, ["assessment-report"]);
});

test("the final message: a fixed block copied from the engine, JSON-quoted capped strings only, and 'Nothing in the tenant was changed' only when no command was denied and no write call was made", () => {
  const f = section(text(), "Final message");
  assert.match(f, /status --run <id> --message/);
  assert.match(f, /copy|verbatim|paste/i);
  assert.match(f, /never type a (number|count)|do not type|not typed by you|you never retype/i);
  assert.match(f, /60 characters/);
  assert.match(f, /JSON-quoted|quoted/i);
  assert.match(f, /report\/report\.md/);
  assert.match(f, /only if no command was denied and you made no write call|only when no command was denied and no write call was made/i);
  assert.match(f, /own record/i);
  assert.match(f, /not proof that the guard/i);
  assert.match(f, /guardEvidence/);
  assert.match(f, /commandDenied/);
  assert.match(f, /not human reviewed|not reviewed by a person/i);
  assert.match(f, /does not prove|do(es)? not prove/i);
});

test("the agent is installed by the CLI with its skills, the plugin ships no .mcp.json, and the plugin manifest declares nothing but the dependency", () => {
  assert.ok(!existsSync(join(PLUGIN, ".mcp.json")), "no .mcp.json: no server starts by itself");
  const m = JSON.parse(read(join(PLUGIN, ".claude-plugin", "plugin.json")));
  assert.equal(m.name, "azure-waf-review");
  assert.equal(m.version, "0.2.0", "review plugin release version");
  for (const k of ["hooks", "mcpServers", "agents"]) assert.equal(m[k], undefined, k);
  assert.deepEqual(readdirSync(join(PLUGIN, "agents")), ["azure-waf-reviewer.md"]);
  assert.deepEqual(readdirSync(join(PLUGIN, "skills")).sort(), ["architecture-diagram", "azure-waf-review"]);
  assert.ok(existsSync(join(PLUGIN, "references", "azure-mcp-optional.md")));
  assert.ok(existsSync(join(PLUGIN, "references", "decision-record-template.md")));
  if (!ROOT) return;
  const mk = JSON.parse(read(join(ROOT, ".claude-plugin", "marketplace.json")));
  assert.ok(mk.plugins.some((p) => p.name === "azure-waf-review"));
  const pkg = JSON.parse(read(join(ROOT, "package.json")));
  assert.equal(pkg.version, "0.7.0", "npm release version");
});

test("hooks/hooks.json: exec form (command plus args), onFailure block, one entry per matcher of the spec, the guard of this plugin, wrapped in the hooks key", () => {
  const cfg = JSON.parse(read(join(PLUGIN, "hooks", "hooks.json")));
  assert.deepEqual(Object.keys(cfg).sort(), ["description", "hooks"]);
  assert.deepEqual(Object.keys(cfg.hooks), ["PreToolUse"]);
  const entries = cfg.hooks.PreToolUse;
  assert.deepEqual(entries.map((e) => e.matcher).sort(), ["Bash", "Edit", "Glob", "Grep", "Read", "Write", "mcp__azure-waf__.*"].sort());
  for (const e of entries) {
    assert.equal(e.hooks.length, 1);
    const h = e.hooks[0];
    assert.equal(h.type, "command");
    assert.equal(h.command, "node");
    assert.deepEqual(h.args, ["${CLAUDE_PLUGIN_ROOT}/hooks/azure-waf-reviewer-guard.mjs"]);
    assert.equal(h.onFailure, "block");
  }
  assert.ok(existsSync(join(PLUGIN, "hooks", "azure-waf-reviewer-guard.mjs")));
});

test("the guard exits 0 and prints nothing for the main conversation under every matcher of hooks.json, so onFailure block can only act on a real failure to start", async () => {
  const { spawnSync } = await import("node:child_process");
  const cfg = JSON.parse(read(join(PLUGIN, "hooks", "hooks.json")));
  const guardFile = join(PLUGIN, "hooks", "azure-waf-reviewer-guard.mjs");
  for (const e of cfg.hooks.PreToolUse) {
    const tool = e.matcher.endsWith(".*") ? "mcp__azure-waf__x" : e.matcher;
    for (const input of [{ tool_name: tool, tool_input: {}, cwd: "/" }, { tool_name: tool, tool_input: { command: "az login" }, cwd: "/", agent_type: "general-purpose" }, { tool_name: tool, tool_input: { file_path: "/etc/passwd" }, cwd: "/", agent_type: "" }]) {
      const r = spawnSync(process.execPath, [guardFile], { input: JSON.stringify(input), encoding: "utf8" });
      assert.equal(r.status, 0, `${tool}: ${r.stderr}`);
      assert.equal(r.stdout + r.stderr, "");
    }
  }
});

test("the README documents the hook failure mode, the minimum versions, the whole-session effect on every matched tool, the per-call cost, the recovery and the recommendation to enable the plugin only in the audit distro", { skip: !ROOT && "repository root not found" }, () => {
  const t = read(join(ROOT, "README.md"));
  const i = t.indexOf("azure-waf-reviewer");
  assert.ok(i >= 0, "the README names the agent");
  for (const re of [/2\.1\.295/, /2\.1\.328/, /onFailure/, /whole session|every (matched )?(call|tool)/i, /Node process|per[- ]call/i, /\/plugin/, /audit (distro|profile)/i, /not verified/i, /permissions\.deny/, /fails? open/i, /exec form/i]) assert.match(t, re, String(re));
});

test("the README states the prerequisites: Node 22 only for the optional MCP package, the dedicated read-only identity and isolated profile, the WSL audit distro, Reader and Security Reader at the root management group and never elevated access; and that the data passes through the model provider", { skip: !ROOT && "repository root not found" }, () => {
  const t = read(join(ROOT, "README.md"));
  for (const re of [/Node(\.js)? 22/, /Security Reader/, /AZURE_CONFIG_DIR/, /WSL/, /root management group/i, /elevat/i, /model provider/i, /azure-waf-reviewer/, /azure-mcp-optional/]) assert.match(t, re, String(re));
});

test("N4: no command line in a code block of the agent file holds a character the guard denies (`$`, braces, quotes, backslashes), so every line the agent copies is a valid command", () => {
  const t = text();
  for (const m of t.matchAll(/```text\n([\s\S]*?)\n```/g)) for (const line of m[1].split("\n")) assert.ok(!/[$`{}"'\\]/.test(line.replace(/<[^>]*>/g, "")), `a line of a code block holds a forbidden character: ${line.slice(0, 100)}`);
});

test("N5: the agent file says that a tool outside the seven matchers is never seen by the guard and is kept out only by the `tools` list of the frontmatter", () => {
  const t = text();
  assert.match(t, /outside the seven matchers|not one of the seven/i);
  assert.match(t, /`tools`[^.]*frontmatter|frontmatter[^.]*`tools`/i);
  const fm = fmOf(t);
  for (const x of ["WebFetch", "WebSearch", "Task", "Agent"]) assert.ok(!fm.list("tools").includes(x), x);
});

test("I1: the README and the agent file say that a guard that cannot read its input fails closed, as decision D5 asks", { skip: !ROOT && "repository root not found" }, () => {
  for (const f of [text(), read(join(ROOT, "README.md"))]) assert.match(f, /cannot read its input|input (it )?cannot (read|parse)|unreadable input/i);
});
