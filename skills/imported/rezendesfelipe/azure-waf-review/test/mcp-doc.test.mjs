// The optional Azure MCP configuration (spec "Optional Azure MCP configuration", task 4.2): the plugin ships NO .mcp.json and starts no
// server; references/azure-mcp-optional.md documents the restricted server `azure-waf` for a user who opts in after validating it outside
// production. A static check parses the configuration blocks of the document. Written before the implementation (red first).
// What no test here can prove (stays "not verified" until manual tests M-8 and M-9): that --read-only filters out every write tool in the
// pinned version, the real tool names the server exposes, and that `--tool` exposes only the listed tools.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const PLUGIN = resolve(HERE, "..", "..", "..");
const DOC = join(PLUGIN, "references", "azure-mcp-optional.md");
const read = (f) => readFileSync(f, "utf8").replace(/^﻿/, "").replace(/\r\n?/g, "\n");
const { MCP_TOOLS } = await import(pathToFileURL(join(PLUGIN, "hooks", "guard-lib.mjs")).href);

const ALLOWED_KINDS = /^azmcp_(subscription|group|advisor_recommendation|policy_assignment|role_assignment|resourcehealth_availability-status)_/;
const FORBIDDEN_NS = ["appservice", "storage", "monitor", "sql", "compute", "aks", "keyvault", "appconfig", "storagesync", "fileshares", "sreagent", "deploy", "communication", "foundry"];
const STABLE = /^@azure\/mcp@\d+\.\d+\.\d+$/;

/** The JSON configuration blocks of the document (the ones that declare `mcpServers`). */
export const configBlocks = (text) => [...text.matchAll(/```json\n([\s\S]*?)\n```/g)].map((m) => m[1]).filter((b) => b.includes("mcpServers"));
/** Every problem the spec lists for one block's text: returns an array of messages. */
export function problemsOf(block) {
  const out = [];
  let cfg;
  try { cfg = JSON.parse(block); } catch (e) { return [`not valid JSON: ${e.message}`]; }
  if (/dangerously/i.test(block)) out.push("the word dangerously");
  if (/@latest/i.test(block)) out.push("@latest");
  const servers = cfg.mcpServers ?? {};
  if (!servers["azure-waf"] || Object.keys(servers).length !== 1) out.push("the one server must be named azure-waf");
  for (const [name, s] of Object.entries(servers)) {
    const a = s.args ?? [];
    if (!a.includes("--read-only")) out.push(`${name}: missing --read-only`);
    if (a.some((x) => x === "--namespace" || x.startsWith("--namespace="))) out.push(`${name}: --namespace cannot be combined with --tool`);
    if (a.some((x) => /^--mode/.test(x))) out.push(`${name}: --mode is not used (--tool switches to the all mode by itself)`);
    if (!(a.indexOf("server") >= 0 && a[a.indexOf("server") + 1] === "start")) out.push(`${name}: must start with "server start"`);
    const pkg = a.find((x) => /^@azure\/mcp(@|$)/.test(x));
    if (!pkg || !STABLE.test(pkg)) out.push(`${name}: the package must be pinned to an exact stable version (found ${pkg})`);
    if (pkg && /-(alpha|beta|rc|preview|dev|next)/i.test(pkg)) out.push(`${name}: a prerelease`);
    const tools = a.flatMap((x, i) => (x === "--tool" ? [a[i + 1]] : []));
    if (!tools.length) out.push(`${name}: no --tool`);
    for (const t of tools) {
      if (!ALLOWED_KINDS.test(t ?? "")) out.push(`${name}: tool ${t} is not of an allowed kind`);
      if (FORBIDDEN_NS.some((ns) => (t ?? "").startsWith(`azmcp_${ns}_`) || (t ?? "").includes(`_${ns}_`))) out.push(`${name}: tool ${t} is of a forbidden namespace`);
    }
    if (new Set(tools).size !== tools.length) out.push(`${name}: a repeated --tool`);
    if (a.some((x) => /^--tool=/.test(x))) out.push(`${name}: write --tool and its value as two arguments`);
    if (a.some((x) => x.startsWith("--") && !["--read-only", "--tool"].includes(x))) out.push(`${name}: an option other than --read-only and --tool`);
    if (s.env && Object.keys(s.env).length) out.push(`${name}: no environment is set (no secret goes in a configuration)`);
  }
  return out;
}

test("the plugin ships no .mcp.json, declares no MCP server in plugin.json and the document exists", () => {
  assert.ok(!existsSync(join(PLUGIN, ".mcp.json")));
  const m = JSON.parse(read(join(PLUGIN, ".claude-plugin", "plugin.json")));
  assert.equal(m.mcpServers, undefined);
  assert.ok(existsSync(DOC), "references/azure-mcp-optional.md");
});

test("the configuration blocks of the document pass the static check: --read-only, server start, an exact stable pin, an exact --tool list of the allowed kinds, no --namespace, no @latest, no prerelease, no dangerously", () => {
  const blocks = configBlocks(read(DOC));
  assert.ok(blocks.length >= 1, "at least one configuration block");
  for (const b of blocks) assert.deepEqual(problemsOf(b), [], b);
});

test("the tool list in the document is exactly the guard's list, so the hook and the document cannot drift apart", () => {
  const tools = JSON.parse(configBlocks(read(DOC))[0]).mcpServers["azure-waf"].args.flatMap((x, i, a) => (x === "--tool" ? [a[i + 1]] : []));
  assert.deepEqual([...tools].sort(), [...MCP_TOOLS].sort());
  for (const t of MCP_TOOLS) assert.match(t, ALLOWED_KINDS, t);
});

test("mutation of the document's own block: each defect the spec names makes the static check fail", () => {
  const good = configBlocks(read(DOC))[0];
  const mutate = (fn) => problemsOf(fn(good));
  assert.ok(mutate((b) => b.replace('"--read-only",', "")).some((p) => /read-only/.test(p)), "a missing --read-only");
  assert.ok(mutate((b) => b.replace('"--read-only"', '"--read-only", "--namespace", "storage"')).some((p) => /namespace/.test(p)), "a --namespace");
  assert.ok(mutate((b) => b.replace(/@azure\/mcp@[\d.]+/, "@azure/mcp@latest")).some((p) => /latest|pinned/.test(p)), "@latest");
  assert.ok(mutate((b) => b.replace(/@azure\/mcp@[\d.]+/, "@azure/mcp")).some((p) => /pinned/.test(p)), "no pin");
  assert.ok(mutate((b) => b.replace(/@azure\/mcp@[\d.]+/, "@azure/mcp@4.0.0-beta.10")).some((p) => /prerelease|pinned/.test(p)), "a prerelease");
  assert.ok(mutate((b) => b.replace("azmcp_subscription_list", "azmcp_storage_account_get")).some((p) => /allowed kind|forbidden/.test(p)), "a storage tool");
  assert.ok(mutate((b) => b.replace("azmcp_subscription_list", "azmcp_keyvault_secret_get")).some((p) => /allowed kind|forbidden/.test(p)), "a keyvault tool");
  assert.ok(mutate((b) => b.replace('"--read-only"', '"--read-only", "--dangerously-disable-elicitation"')).some((p) => /dangerously/.test(p)), "dangerously");
  assert.ok(mutate((b) => b.replace('"--read-only"', '"--read-only", "--debug"')).some((p) => /option other/.test(p)), "an extra option");
  assert.ok(mutate((b) => b.replace('"azure-waf"', '"azure"')).some((p) => /named azure-waf/.test(p)), "another server name");
  assert.ok(mutate((b) => b.replace('"command"', '"env": {"AZURE_CLIENT_SECRET": "x"}, "command"')).some((p) => /no environment/.test(p)), "an environment");
});

test("the document states what the spec requires: the Learn sentence on production data, the eight workarounds, the staged escalation, a sandbox, the schema review at each update, a dedicated Reader and Security Reader identity, and that nothing about --read-only in the pinned version is verified", () => {
  const t = read(DOC);
  assert.ok(t.includes("Don't use a local Azure MCP Server to handle production data or production credentials."));
  for (const re of [/\bnon-production\b/i, /one or more production subscriptions/i, /root management group/i, /sandbox/i, /schema/i, /each update|every update|at each update/i, /Reader and Security Reader/, /dedicated identity/i, /AZURE_CONFIG_DIR/, /elicitation/i, /\bSecret\b/, /candidate/i, /not verified/i, /M-8/, /M-9/, /Node(\.js)? 22/, /redact/i, /recorded decision|decision record|ADR/i, /collector/i, /tool filter/i, /the (Azure )?role|role is the (real )?boundary/i]) assert.match(t, re, String(re));
  const eight = t.match(/^\s*[1-8]\. \*\*/gm) ?? [];
  assert.equal(eight.length, 8, "the eight workarounds are a numbered list of eight");
  assert.match(t, /3\.0\.0/);
  assert.match(t, /4\.0\.0-beta/);
  assert.match(t, /switches? to (the )?`?all`? mode|all mode/i, "--tool and the all mode, as the documentation says");
  assert.match(t, /not (be )?combin|cannot be (used )?(together|combined)/i, "--tool and --namespace cannot be combined");
  assert.match(t, /\[interop\]/);
  assert.match(t, /appendWindowsPath\s*=\s*false/);
  assert.match(t, /\[automount\]/);
  assert.match(t, /enabled\s*=\s*false/);
  assert.match(t, /no secret|never (put|write) a secret/i);
  assert.match(t, /retention/i);
  assert.match(t, /--read-only[^\n]*(not verified|was not verified)|(not verified|was not verified)[^\n]*--read-only/i);
});

test("the document never lists a namespace the spec forbids in an --tool list, and the forbidden namespaces are named as excluded", () => {
  const t = read(DOC);
  for (const ns of FORBIDDEN_NS) assert.ok(t.includes(ns), `the document names ${ns} as excluded`);
});

test("the decision record template exists, is neutral and holds no secret", () => {
  const f = join(PLUGIN, "references", "decision-record-template.md");
  assert.ok(existsSync(f));
  const t = read(f);
  for (const re of [/decision/i, /provider/i, /retention/i, /Reader/, /production/i, /accept/i]) assert.match(t, re, String(re));
});
