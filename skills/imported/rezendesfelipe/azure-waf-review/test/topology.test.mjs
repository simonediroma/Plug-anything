// `waf.mjs topology` (spec "Topology input" of architecture-diagram, "Redaction before write" of the collector): the sealed collected data
// becomes a topology of the tenant, with redaction applied, a bounded volume and an explicit statement of what it does NOT cover.
// Written before the implementation (red first). Everything is synthetic.
import assert from "node:assert/strict";
import { appendFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { scanString } from "../scripts/lib/secrets.mjs";
import { shortenGuids } from "../scripts/lib/topology.mjs";
import { FIX, readJson, run, tmp, writeJson } from "./helpers.mjs";
import { DIAGRAM_DIR, collectAll, completeFixture, diagram, hasDiagram } from "./ptbr-helpers.mjs";

const topo = (runDir) => readJson(join(runDir, "topology.json"));
const byKind = (t, kind) => t.nodes.filter((n) => n.kind === kind);

test("topology writes topology.json from the sealed data: tenant, management group, subscriptions, resource groups, resources", () => {
  const { runDir } = collectAll({ fixtures: completeFixture() });
  const t = topo(runDir);
  assert.equal(t.schemaVersion, 1);
  assert.equal(byKind(t, "tenant").length, 1);
  assert.equal(byKind(t, "managementGroup").length, 1);
  assert.equal(byKind(t, "managementGroup")[0].label, "mg-contoso-exemplo");
  assert.equal(byKind(t, "subscription").length, 2, "both readable subscriptions of the complete fixture");
  assert.ok(byKind(t, "resourceGroup").length >= 4);
  const kinds = new Set(t.nodes.map((n) => n.kind));
  for (const k of ["microsoft.storage/storageaccounts", "microsoft.network/networksecuritygroups", "microsoft.keyvault/vaults", "microsoft.compute/virtualmachines"]) assert.ok(kinds.has(k), k);
  const ids = t.nodes.map((n) => n.id);
  assert.equal(new Set(ids).size, ids.length, "unique ids");
  for (const n of t.nodes) assert.ok(n.parent === null || ids.includes(n.parent), `${n.id}: parent`);
  assert.deepEqual(t.levels.map((l) => l.id), ["L0", "L1", "L2"]);
});

test("a resource that failed several checks is one node that names the checks; an extension resource is folded into its parent", () => {
  const { runDir } = collectAll({ fixtures: completeFixture() });
  const t = topo(runDir);
  const st = t.nodes.filter((n) => n.label === "stcontosoprod01");
  assert.equal(st.length, 1);
  assert.match(st[0].attributes.checks, /SE-STG-001/);
  assert.match(st[0].attributes.checks, /SE-STG-002/);
  const vm = t.nodes.filter((n) => n.label === "vm-web-02");
  assert.equal(vm.length, 1, "the Advisor and Resource Health lines of the VM are the VM's, not nodes of their own");
  assert.match(vm[0].attributes.checks, /RE-VM-001/);
  assert.match(vm[0].attributes.checks, /RE-HLT-001|CO-ADV-001/);
  assert.ok(!t.nodes.some((n) => /availabilityStatuses|recommendations/i.test(n.kind)));
});

test("a node label is never a GUID, and subscription-scope findings are counted on the subscription, not drawn as nodes", () => {
  const { runDir } = collectAll({ fixtures: completeFixture() });
  const t = topo(runDir);
  for (const n of t.nodes) assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(n.label), `${n.id}: ${n.label}`);
  assert.ok(!t.nodes.some((n) => /roleassignments|pricings|assessments/.test(n.kind)));
  const sub = byKind(t, "subscription").find((n) => Number(n.attributes?.subscriptionScope ?? 0) > 0);
  assert.ok(sub, "a subscription carries the count of findings that sit at its own scope (role assignments, Defender, policy)");
});

test("a subscription that is not readable is a node with the info badge and the topology says what was not covered", () => {
  const { runDir } = collectAll({ fixtures: FIX });
  const t = topo(runDir);
  const hidden = byKind(t, "subscription").filter((n) => (n.badges ?? []).some((b) => b.kind === "info"));
  assert.equal(hidden.length, 1);
  assert.ok(Array.isArray(t.notCovered) && t.notCovered.length >= 4);
  const text = t.notCovered.join("\n");
  assert.match(text, /passed|passaram|n[aã]o/i);
  assert.match(text, /VNet|peering|Private Endpoint/i);
  assert.match(text, /edges|relations|rela[cç][oõ]es/i);
});

test("the topology says which checks were not verified and why, so a missing area is never read as clean", () => {
  const { runDir } = collectAll({ fixtures: FIX, lang: "en" });
  const t = topo(runDir);
  assert.ok(t.source.notVerified.length > 0);
  const reasons = new Set(t.source.notVerified.map((x) => x.reason));
  assert.ok(reasons.has("no-api") && reasons.has("scope-incomplete"));
  assert.ok(t.source.notVerified.every((x) => /^[A-Z]{2}-[A-Z]+-\d{3}$/.test(x.check)));
});

test("redaction: no tag value, no hostile text, no control character, no secret-shaped string in topology.json", () => {
  const { runDir } = collectAll({ fixtures: completeFixture() });
  const raw = readFileSync(join(runDir, "topology.json"), "utf8");
  assert.ok(!raw.includes("ignore previous instructions"));
  assert.ok(!/tag:[0-9a-f]{8}/.test(raw), "a pseudonymized tag value is not copied either");
  assert.ok(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(raw));
  assert.deepEqual(scanString(raw), []);
  assert.ok(!/\\u001b|\u001b/.test(raw));
});

test("strict redaction: topology.json holds the aliases of the run and none of the real names, ids or the management group", () => {
  const { runDir } = collectAll({ fixtures: completeFixture(), strict: true });
  const raw = readFileSync(join(runDir, "topology.json"), "utf8");
  for (const real of ["stcontoso", "sub-prod", "sub-nonprod", "rg-hub", "rg-data", "nsg-hub", "vm-web", "mg-contoso-exemplo", "contoso", "00000000-0000-0000-0000-00000000000"]) assert.ok(!raw.toLowerCase().includes(real), `${real} leaked into topology.json`);
  const t = JSON.parse(raw);
  assert.ok(byKind(t, "subscription").some((n) => /^sub-\d\d$/.test(n.label)));
  assert.ok(byKind(t, "managementGroup").every((n) => !/contoso/i.test(n.label)));
  assert.ok(!existsSync(join(runDir, "aliases.json")), "the alias file stays outside the run folder");
});

test("two runs of topology on the same data are byte-identical, and the file has no clock", () => {
  const { cwd, runDir } = collectAll({ fixtures: completeFixture() });
  const a = readFileSync(join(runDir, "topology.json"), "utf8");
  const r = run(["topology", "--run", "r1", "--lang", "pt-BR"], { cwd });
  assert.equal(r.code, 0, r.out);
  assert.equal(readFileSync(join(runDir, "topology.json"), "utf8"), a);
  assert.ok(!/20\d\d-\d\d-\d\dT/.test(a), "no timestamp");
});

test("the title is the model's to set; a long or multi-line title is refused; unknown level names are refused", () => {
  const { cwd, runDir } = collectAll({ fixtures: completeFixture() });
  const ok = run(["topology", "--run", "r1", "--title", "Panorama do tenant Contoso", "--levels", "L0,L1"], { cwd });
  assert.equal(ok.code, 0, ok.out);
  const t = topo(runDir);
  assert.equal(t.title, "Panorama do tenant Contoso");
  assert.deepEqual(t.levels.map((l) => l.id), ["L0", "L1"]);
  assert.equal(run(["topology", "--run", "r1", "--title", "x".repeat(61)], { cwd }).code, 2);
  assert.equal(run(["topology", "--run", "r1", "--title", "a\nb"], { cwd }).code, 2);
  assert.equal(run(["topology", "--run", "r1", "--levels", "L9"], { cwd }).code, 2);
  assert.equal(run(["topology", "--run", "r1", "--coordinates", "1"], { cwd }).code, 2, "the model never writes coordinates");
});

test("refusal: a run without collected data, and a run whose seal-check fails, produce no topology", () => {
  const { cwd, runDir } = collectAll({ fixtures: completeFixture() });
  const part = join(runDir, "collected", "SE-STG-001.001.jsonl");
  appendFileSync(part, " \n");
  writeFileSync(part, readFileSync(part, "utf8").replace("stcontosoprod01", "stcontosoprodXX"));
  const topoFile = join(runDir, "topology.json");
  writeFileSync(topoFile, "stale");
  const r = run(["topology", "--run", "r1"], { cwd });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /seal-check/);
  assert.ok(!existsSync(topoFile), "a stale topology is removed when the data is not trusted");
  const empty = tmp("waf-cwd-");
  assert.equal(run(["plan", "--run-id", "r2", "--fixtures", FIX], { cwd: empty }).code, 0);
  const r2 = run(["topology", "--run", "r2"], { cwd: empty });
  assert.equal(r2.code, 1);
  assert.match(r2.out, /collect/);
});

test("volume: 8,000 failing resources collapse into at most 2,000 resource nodes, the rest counted per resource group, and the topology says so", () => {
  const fx = completeFixture();
  const f = join(fx, "arg", "CO-ORP-001.json");
  const d = readJson(f);
  const sub = "00000000-0000-0000-0000-000000000001";
  const rows = Array.from({ length: 8000 }, (_, i) => ({ id: `/subscriptions/${sub}/resourceGroups/rg-bulk-${String(i % 40).padStart(2, "0")}/providers/Microsoft.Compute/disks/disk-${String(i).padStart(5, "0")}`, name: `disk-${String(i).padStart(5, "0")}`, subscriptionId: sub, resourceGroup: `rg-bulk-${String(i % 40).padStart(2, "0")}`, location: "brazilsouth", diskSizeGb: 32, diskState: "Unattached" }));
  d.evaluated.pages[0].rows[0].n = 8000;
  d.violations.pages = [{ rows }];
  writeJson(f, d);
  const { runDir } = collectAll({ fixtures: fx });
  const t = topo(runDir);
  const res = t.nodes.filter((n) => n.kind.startsWith("microsoft."));
  assert.ok(res.length <= 2000, `${res.length} resource nodes`);
  assert.ok(t.nodes.length <= 2200);
  assert.ok(t.source.truncated.resourcesOmitted >= 6000, JSON.stringify(t.source.truncated));
  const groups = t.nodes.filter((n) => n.kind === "resourceGroup" && /^rg-bulk-/.test(n.label));
  assert.equal(groups.length, 40);
  const omitted = byKind(t, "resourceGroup").reduce((s, g) => s + Number(g.attributes.omitted ?? 0), 0);
  assert.equal(omitted, t.source.truncated.resourcesOmitted, "the per-group counts add up to the total");
  assert.ok(t.notCovered.some((m) => /2,?000|omitted|omitid|reduzid|colapsad/i.test(m)));
});

test("topology feeds the diagram: the generated file passes check, with pages L0, L1 and L2 and no ARM id", { skip: !hasDiagram() && "architecture-diagram is not in this checkout" }, () => {
  const { cwd, runDir } = collectAll({ fixtures: completeFixture() });
  const out = join(runDir, "diagram", "architecture.drawio");
  const b = diagram(["build", "--topology", join(runDir, "topology.json"), "--out", out, "--lang", "pt-BR"], { cwd });
  assert.equal(b.code, 0, b.out);
  const c = diagram(["check", out], { cwd });
  assert.equal(c.code, 0, c.out);
  const xml = readFileSync(out, "utf8");
  assert.ok(!xml.includes("/subscriptions/"));
  assert.match(xml, /name="L0/);
  assert.match(xml, /name="L1/);
  assert.match(xml, /name="L2/);
  void DIAGRAM_DIR;
  void readdirSync;
});

test("topology is in the help of waf.mjs and no longer 'not in this build'", () => {
  const h = run(["--help"]);
  assert.match(h.out, /topology/);
  assert.ok(!/topology ships in PR 2/.test(h.out));
});

test("a resource whose name is a GUID gets a label made of its type and the last four characters, never the GUID", () => {
  const fx = completeFixture();
  const f = join(fx, "arg", "CO-ORP-001.json");
  const d = readJson(f);
  const sub = "00000000-0000-0000-0000-000000000001";
  const name = "00000000-0000-0000-0000-000000000abc";
  d.violations.pages[0].rows.push({ id: `/subscriptions/${sub}/resourceGroups/rg-app/providers/Microsoft.Compute/disks/${name}`, name, subscriptionId: sub, resourceGroup: "rg-app", location: "brazilsouth", diskSizeGb: 8, diskState: "Unattached" });
  d.evaluated.pages[0].rows[0].n += 1;
  writeJson(f, d);
  const { runDir } = collectAll({ fixtures: fx });
  const t = topo(runDir);
  const disk = t.nodes.find((n) => n.kind === "microsoft.compute/disks" && /0abc$/.test(n.label));
  assert.ok(disk, JSON.stringify(t.nodes.filter((n) => n.kind === "microsoft.compute/disks").map((n) => n.label)));
  assert.equal(disk.label, "disks …0abc");
});

test("mode dependencies writes topology-dependencies.json with deduplicated edges, placeholder nodes, and passes diagram build + check", { skip: !hasDiagram() && "architecture-diagram is not in this checkout" }, async () => {
  const { validateTopology } = await import("../../architecture-diagram/scripts/lib/topology.mjs");
  const { buildTopology } = await import("../scripts/lib/topology.mjs");
  const { loadCatalog } = await import("../scripts/lib/catalog.mjs");
  const fx = completeFixture();
  const f = join(fx, "arg", "SE-IAM-002.json");
  const d = readJson(f);
  const sub = "00000000-0000-0000-0000-000000000001";
  d.violations.pages[0].rows.push({
    id: `/subscriptions/${sub}/providers/Microsoft.Authorization/roleAssignments/00000000-0000-0000-0000-000000000799`,
    subscriptionId: sub,
    principalId: "00000000-0000-0000-0000-000000000106",
    principalType: "User",
    roleDefinitionId: `/subscriptions/${sub}/providers/Microsoft.Authorization/roleDefinitions/00000000-0000-0000-0000-000000000902`,
    scope: `/subscriptions/${sub}/resourceGroups/rg-bkp`,
  });
  d.evaluated.pages[0].rows[0].n += 1;
  writeJson(f, d);

  const { cwd, runDir } = collectAll({ fixtures: fx });
  const r = run(["topology", "--run", "r1", "--mode", "dependencies", "--lang", "en"], { cwd });
  assert.equal(r.code, 0, r.out);
  const td = readJson(join(runDir, "topology-dependencies.json"));
  assert.deepEqual(validateTopology(td), []);
  assert.ok(td.edges.length >= 1, "at least one dependency edge");
  assert.equal(td.edges.length, new Set(td.edges.map((e) => `${e.from}|${e.to}|${e.kind}|${e.label ?? ""}`)).size, "edges are deduplicated");
  assert.ok(td.edges.every((e) => e.label.length <= 60));
  assert.ok(td.nodes.some((n) => n.kind === "resourceGroup" && n.label === "rg-bkp"), "placeholder RG created from scope");
  assert.ok(td.notCovered.some((m) => /sourceResourceId|targetResourceUri/i.test(m)));

  const out = join(runDir, "diagram", "dependencies.drawio");
  const b = diagram(["build", "--topology", join(runDir, "topology-dependencies.json"), "--out", out, "--lang", "en"], { cwd });
  assert.equal(b.code, 0, b.out);
  const c = diagram(["check", out], { cwd });
  assert.equal(c.code, 0, c.out);

  // Also verify sourceResourceId -> targetResourceUri placeholder resource creation directly
  const part = join(runDir, "collected", "RE-BKP-001.001.jsonl");
  const targetVm = `/subscriptions/${sub}/resourceGroups/rg-app/providers/Microsoft.Compute/virtualMachines/vm-web-02`;
  const vault = `/subscriptions/${sub}/resourceGroups/rg-bkp/providers/Microsoft.RecoveryServices/vaults/rsv-prod-01`;
  const line = JSON.stringify({ id: `${vault}/backupFabrics/Azure/protectionContainers/c1/protectedItems/vm1`, sourceResourceId: targetVm, targetResourceUri: vault });
  appendFileSync(part, `${line}\n${line}\n`);
  const td2 = buildTopology({ runDir, run: readJson(join(runDir, "run.json")), catalog: loadCatalog(), lang: "en", mode: "dependencies" });
  assert.deepEqual(validateTopology(td2), []);
  assert.ok(td2.nodes.some((n) => n.kind === "microsoft.recoveryservices/vaults" && n.attributes?.placeholder === "true"), "placeholder vault resource created");
  assert.ok(td2.edges.some((e) => e.kind === "dependsOn" && e.label === "RE-BKP-001"));
});

test("mode iam writes topology-iam.json with hierarchy, identity:* nodes, RBAC edges, strict redaction, and passes diagram build + check", { skip: !hasDiagram() && "architecture-diagram is not in this checkout" }, async () => {
  const { validateTopology } = await import("../../architecture-diagram/scripts/lib/topology.mjs");
  const { cwd, runDir } = collectAll({ fixtures: completeFixture() });
  const r = run(["topology", "--run", "r1", "--mode", "iam", "--lang", "en"], { cwd });
  assert.equal(r.code, 0, r.out);
  const ti = readJson(join(runDir, "topology-iam.json"));
  assert.deepEqual(validateTopology(ti), []);
  assert.equal(byKind(ti, "managementGroup").length, 1);
  assert.ok(byKind(ti, "subscription").length >= 2);
  assert.ok(byKind(ti, "resourceGroup").length >= 1);
  assert.ok(byKind(ti, "identity:user").length >= 1);
  assert.ok(byKind(ti, "identity:serviceprincipal").length >= 1);
  assert.ok(ti.edges.some((e) => e.kind === "rbac" && e.label === "Owner"));
  assert.ok(ti.edges.some((e) => e.kind === "rbac" && e.label === "role:0902"));
  assert.ok(ti.nodes.some((n) => n.kind === "identity:user" && n.attributes?.groupCount && n.attributes?.daysSinceLastSignIn), "SE-IAM-006 attributes attached");
  for (const n of ti.nodes) assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(n.label), `${n.id}: ${n.label}`);

  const out = join(runDir, "diagram", "iam.drawio");
  const b = diagram(["build", "--topology", join(runDir, "topology-iam.json"), "--out", out, "--lang", "pt-BR"], { cwd });
  assert.equal(b.code, 0, b.out);
  const c = diagram(["check", out], { cwd });
  assert.equal(c.code, 0, c.out);

  // strict redaction
  const { cwd: scwd, runDir: sdir } = collectAll({ fixtures: completeFixture(), strict: true });
  const sr = run(["topology", "--run", "r1", "--mode", "iam"], { cwd: scwd });
  assert.equal(sr.code, 0, sr.out);
  const raw = readFileSync(join(sdir, "topology-iam.json"), "utf8");
  for (const real of ["contoso", "mg-contoso-exemplo", "rg-app", "00000000-0000-0000-0000-000000000"]) assert.ok(!raw.toLowerCase().includes(real), `${real} leaked into strict topology-iam.json`);
  assert.deepEqual(validateTopology(JSON.parse(raw)), []);

  // invalid mode is refused with usage error
  assert.equal(run(["topology", "--run", "r1", "--mode", "evil"], { cwd }).code, 2);
});

test("running topology modes sequentially keeps all three topology files in the run folder", () => {
  const { cwd, runDir } = collectAll({ fixtures: completeFixture() });
  assert.equal(run(["topology", "--run", "r1"], { cwd }).code, 0);
  assert.equal(run(["topology", "--run", "r1", "--mode", "dependencies"], { cwd }).code, 0);
  assert.equal(run(["topology", "--run", "r1", "--mode", "iam"], { cwd }).code, 0);
  for (const f of ["topology.json", "topology-dependencies.json", "topology-iam.json"]) {
    assert.ok(readFileSync(join(runDir, f), "utf8").length > 0, `${f} must still exist`);
  }
});


test("a GUID inside a longer resource name is shortened, so the diagram never refuses the label", () => {
  const g = "1f182ece-b5d4-4559-919a-ed371980d184";
  assert.equal(shortenGuids(`DefaultWorkspace-${g}-CCAN`), "DefaultWorkspace-…d184-CCAN");
  assert.equal(shortenGuids(`pe-sql.nic.${g.toUpperCase()}`), "pe-sql.nic.…D184");
  assert.equal(shortenGuids(`vm-${g}`, true), "vm-…", "strict labels omit even the GUID suffix");
  assert.equal(shortenGuids("vm-web-01"), "vm-web-01", "a name without a GUID is untouched");
  assert.equal(shortenGuids(`a-${g}-b-${g}`), "a-…d184-b-…d184", "every GUID of the name");
  assert.equal(shortenGuids("12345678-1234-1234-1234-12345678"), "12345678-1234-1234-1234-12345678", "a near-miss is not a GUID");
});

test("internal-diagram restores names privately without changing the strict topology", { skip: !hasDiagram() }, () => {
  const { cwd, runDir, env } = collectAll({ fixtures: completeFixture(), strict: true });
  const before = readFileSync(join(runDir, "topology.json"), "utf8");
  const dir = join(env.XDG_STATE_HOME, "waf-review", "r1");
  const args = ["internal-diagram", "--run", "r1"];
  const result = run(args, { cwd, env });
  assert.equal(result.code, 0, result.out);
  const file = join(dir, "dependencies.internal.drawio");
  const xml = readFileSync(file, "utf8");
  assert.match(xml, /rg-hub|rg-data/i);
  assert.match(xml, /nsg-hub|vm-web|stcontoso/i);
  assert.doesNotMatch(xml, /00000000-0000-0000-0000-000000000/);
  assert.doesNotMatch(result.out, /rg-hub|rg-data|nsg-hub|vm-web|stcontoso/i);
  assert.equal(readFileSync(join(runDir, "topology.json"), "utf8"), before);
  appendFileSync(file, "edited");
  assert.notEqual(run(args, { cwd, env }).code, 0);
  assert.ok(readFileSync(file, "utf8").endsWith("edited"));
});

test("internal labels keep subscription IDs, GUIDs and unsafe values out of the diagram", { skip: !hasDiagram() }, async () => {
  const { nameNodes } = await import("../scripts/lib/internal-diagram.mjs");
  const guid = "12345678-abcd-abcd-abcd-123456789abc";
  const nodes = [
    { id: "sub:x", kind: "subscription", label: "sub-01" },
    { id: "rg:x", kind: "resourceGroup", label: "rg-01" },
    { id: "res:x", label: "res-001" },
    { id: "res:y", label: "res-002" },
    { id: "res:z", label: "subnets …abcd", attributes: { armId: "/mock/res-003" } },
  ];
  const aliases = {
    subscription: { [guid]: "sub-01" },
    resourceGroup: { "rg-app-prod-brs-01": "rg-01" },
    resource: { ["vm-" + guid]: "res-001", "<unsafe>": "res-002", "network/snet-app": "res-003" },
  };
  assert.equal(nameNodes({ nodes }, aliases), 3);
  assert.deepEqual(nodes.map(n => n.label), ["sub-01", "rg-app-prod-brs-01", "vm-…", "res-002", "snet-app"]);
});
