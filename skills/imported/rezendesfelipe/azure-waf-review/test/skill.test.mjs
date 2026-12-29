// Packaging of the skill azure-waf-review (spec "Skill packaging", tasks 1.1 and 3.1, 3.6): the line limit of SKILL.md, the references it
// links, the instruction-only statement, the manual test steps, the manifest and the marketplace entry, and what PR 4 added (the agent and the hook; still no .mcp.json). Written before the implementation (red first).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { ENGINE, readText, repoRoot } from "./helpers.mjs";

const PLUGIN = join(dirname(dirname(ENGINE)));
const ROOT = repoRoot();
const md = () => readText(join(ENGINE, "SKILL.md"));
const fm = (t) => Object.fromEntries([...t.split("\n---")[0].matchAll(/^([a-z-]+): (.*)$/gm)].map((m) => [m[1], m[2]]));
const REFS = ["procedure.md", "catalog-format.md", "coverage.md", "pillars.md", "privacy.md", "questionnaire.md", "manual-test.md", "prompts.md"];

test("SKILL.md has at most 100 lines (the test reports the count), a name equal to its folder and a third-person description of at most 1024 characters that says it is read-only", () => {
  assert.ok(existsSync(join(ENGINE, "SKILL.md")), "SKILL.md exists");
  const t = md();
  const lines = t.replace(/\n$/, "").split("\n").length;
  assert.ok(lines <= 100, `SKILL.md has ${lines} lines (the limit is 100)`);
  const f = fm(t);
  assert.equal(f.name, "azure-waf-review");
  assert.ok(f.description.length <= 1024, `${f.description.length} characters`);
  assert.match(f.description, /read-only/i);
  assert.match(f.description, /Use when/);
  assert.ok(!/\b(I|you)\b/.test(f.description), "third person");
});

test("every reference exists, is linked from SKILL.md, and prompts.md is linked exactly once", () => {
  const t = md();
  for (const r of REFS) {
    assert.ok(existsSync(join(ENGINE, "references", r)), `references/${r} exists`);
    assert.ok(t.includes(`references/${r}`), `SKILL.md links references/${r}`);
  }
  for (const m of t.matchAll(/references\/[A-Za-z0-9._-]+\.md/g)) assert.ok(existsSync(join(ENGINE, m[0])), m[0]);
  assert.equal(t.split("references/prompts.md").length - 1, 1);
});

test("each reference is linked at the step that uses it (a link in the steps, not only in a list at the end)", () => {
  const t = md();
  const steps = t.slice(t.search(/^## (Steps|Procedure|Instructions)/m));
  for (const r of ["procedure.md", "coverage.md", "questionnaire.md", "privacy.md"]) assert.ok(steps.includes(`references/${r}`), r);
});

test("SKILL.md states the hard rules: read-only and no remediation, no login, data passes through the provider, untrusted tenant strings, no score", () => {
  const t = md().toLowerCase();
  for (const re of [/read-only/, /no (login|az login)|never (run|use) `?az login/, /model provider/, /untrusted|never instructions|data, never/, /no (numeric )?score|never a score|no score/, /not verified/, /fallback|chain/]) assert.match(t, re, String(re));
});

test("the three controls that are instruction only are listed as such in SKILL.md and in the method reference", () => {
  for (const f of [md(), readText(join(ENGINE, "references", "procedure.md"))]) {
    const t = f.toLowerCase();
    assert.match(t, /instruction only/);
    assert.match(t, /assess\.mjs render/);
    assert.match(t, /non-critical/);
    assert.match(t, /review --approve/);
  }
});

test("manual-test.md lists the steps M-0 to M-12 and what may be reported without client data", () => {
  const t = readText(join(ENGINE, "references", "manual-test.md"));
  for (let i = 0; i <= 12; i++) assert.match(t, new RegExp(`\\bM-${i}\\b`), `M-${i}`);
  assert.match(t, /Report without client data|Relat(e|ar) sem dados/i);
  assert.match(t, /not verified|não verificado/i);
});

test("pillars.md holds the ids and our own short labels for the five checklists and no Microsoft text (no long quotation)", () => {
  const t = readText(join(ENGINE, "references", "pillars.md"));
  const waf = JSON.parse(readFileSync(join(ENGINE, "catalog", "waf-ids.json"), "utf8"));
  for (const l of Object.values(waf.checklists)) for (const [id, label] of Object.entries(l.ids)) assert.ok(t.includes(id) && t.includes(label), `${id} ${label}`);
  assert.ok(!/learn\.microsoft\.com[^\s]*\s*"/.test(t));
  for (const line of t.split("\n")) assert.ok(line.length < 400, `a line of ${line.length} characters looks like copied text`);
});

test("the plugin manifest is minimal and valid, the marketplace lists the plugin, the agent and the hook exist (PR 4) and there is no .mcp.json", () => {
  const m = JSON.parse(readFileSync(join(PLUGIN, ".claude-plugin", "plugin.json"), "utf8"));
  assert.equal(m.name, "azure-waf-review");
  assert.ok(m.description.length > 20);
  for (const k of ["hooks", "mcpServers", "agents"]) assert.equal(m[k], undefined, `plugin.json declares ${k} by the default folders, not inline`);
  assert.ok(!existsSync(join(PLUGIN, ".mcp.json")), "no .mcp.json: no MCP server starts by itself");
  assert.ok(existsSync(join(PLUGIN, "hooks", "hooks.json")), "the guard hook is PR 4");
  assert.ok(existsSync(join(PLUGIN, "agents", "azure-waf-reviewer.md")), "the agent is PR 4");
  assert.deepEqual(readdirSync(join(PLUGIN, "skills")).sort(), ["architecture-diagram", "azure-waf-review"]);
  if (!ROOT) return;
  const mk = JSON.parse(readFileSync(join(ROOT, ".claude-plugin", "marketplace.json"), "utf8"));
  const e = mk.plugins.find((p) => p.name === "azure-waf-review");
  assert.ok(e, "marketplace entry");
  assert.equal(e.source, "./plugins/azure-waf-review");
  assert.match(e.description, /read-only|somente leitura/i);
});

test("both skills have a declared context budget and the budget check passes", () => {
  if (!ROOT) return;
  const b = JSON.parse(readFileSync(join(ROOT, "docs", "aep", "context-budgets.json"), "utf8"));
  assert.ok(b.capabilities["skill:azure-waf-review"]?.budget > 0);
  assert.ok(b.capabilities["skill:architecture-diagram"]?.budget > 0);
  const r = spawnSync(process.execPath, [join(ROOT, "scripts", "context-budget.mjs")], { cwd: ROOT, encoding: "utf8" });
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
});

test("the plugin ships no secret and no real GUID in its references (the fixtures use zeros)", () => {
  for (const r of REFS) {
    const t = existsSync(join(ENGINE, "references", r)) ? readText(join(ENGINE, "references", r)) : "";
    for (const g of t.match(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi) ?? []) assert.match(g, /^0{8}-0{4}-0{4}-0{4}-0{9}[0-9a-f]{3}$/, `${r}: ${g}`);
  }
  assert.ok(existsSync(join(ENGINE, "references", "prompts.md")));
});
