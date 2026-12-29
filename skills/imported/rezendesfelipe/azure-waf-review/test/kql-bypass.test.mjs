// The attacks the independent review reproduced against the KQL allowlist and the projection rules (B-1 a, b, c; I-1),
// plus the variations (case, tabs, new lines, Unicode). Every query below was ACCEPTED by the first version.
// A query is accepted only if kqlProblems() AND the check-level rules (validateCheck) find nothing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { validateCheck } from "../scripts/lib/catalog.mjs";
import { kqlProblems, projectionProblems } from "../scripts/lib/kql.mjs";

const STD = ["id", "name", "subscriptionId", "resourceGroup", "location"].map((name) => ({ name, type: "string" }));
const fieldsWith = (extra) => [...STD, ...extra];
const WAF = new Set(["SE:06"]);
const checkWith = (violations, outputFields) => ({
  id: "SE-TST-001", pillar: "security", title: "t",
  waf: [{ id: "SE:06", framework: "azure-waf", docDate: "2026-06-26", url: "https://learn.microsoft.com/azure/well-architected/security/checklist", relation: "primary", why: "w" }],
  chain: ["collector"],
  sources: { collector: { kind: "arg", scope: "tenant", evaluated: "resources | where type =~ 'microsoft.storage/storageaccounts' | summarize n=count()", violations } },
  proves: "p", doesNotProve: "d", outputFields, redact: [], limits: { maxRows: 1, maxPages: 1, maxParts: 1, timeoutSec: 1 }, requires: ["Reader"],
});
const refused = (violations, extraFields = []) => validateCheck(checkWith(violations, fieldsWith(extraFields)), { wafIds: WAF }).length > 0;
const BASE = "resources | where type =~ 'microsoft.storage/storageaccounts'";
const P = "id, name, subscriptionId, resourceGroup, location";

test("B-1 (a): an extend alias cannot carry a forbidden or object path into the project", () => {
  const v = { name: "v", type: "string" };
  for (const q of [
    `${BASE} | extend p = tostring(properties.administratorLoginPassword) | project ${P}, v = p`,
    `${BASE} | extend p = tostring(properties) | project ${P}, v = p`,
    `${BASE} | project ${P}, v = tostring(bag_pack('a', properties))`,
    `${BASE} | mv-expand p = properties.x | project ${P}, v = tostring(p)`,
    `${BASE} | join kind=leftouter (resources | project id) on id | project ${P}, v = tostring(properties1)`,
    `${BASE} | extend p = tostring(properties.administratorLoginPassword) | project ${P}, p`,
    `${BASE} | extend v = pack_all() | project ${P}, v`,
  ]) {
    assert.ok(refused(q, [{ ...v, source: "properties.publicNetworkAccess" }]), `accepted: ${q}`);
    assert.ok(refused(q, [{ ...v, source: "properties.administratorLoginPassword" }]), `accepted with a forbidden source: ${q}`);
  }
});

test("B-1 (b): a path that is not on the reviewed allowlist is refused, however innocent it looks", () => {
  for (const path of ["properties.upgradePolicy", "properties.template", "properties.networkProfile", "properties.somethingElse", "properties.siteConfig.appSettings", "properties.primaryKey"]) {
    assert.ok(refused(`${BASE} | project ${P}, v = tostring(${path})`, [{ name: "v", type: "string", source: path }]), path);
  }
  assert.ok(!refused(`${BASE} | project ${P}, v = tostring(properties.publicNetworkAccess)`, [{ name: "v", type: "string", source: "properties.publicNetworkAccess" }]), "the control: an allowlisted path passes");
});

test("B-1 (b): the declared source and the projected expression must be the same, and typed", () => {
  const f = (extra) => [{ name: "v", type: "string", source: "properties.publicNetworkAccess", ...extra }];
  assert.ok(refused(`${BASE} | project ${P}, v = tostring(properties.minimumTlsVersion)`, f()), "another allowlisted path than the declared one");
  assert.ok(refused(`${BASE} | project ${P}, v = properties.publicNetworkAccess`, f()), "no conversion");
  assert.ok(refused(`${BASE} | project ${P}, v = tobool(properties.publicNetworkAccess)`, f()), "a conversion that is not the declared type's");
  assert.ok(refused(`${BASE} | project ${P}, v = tostring(properties.publicNetworkAccess)`, [{ name: "v", type: "bool", source: "properties.publicNetworkAccess" }]), "a bool field fed by a string path");
  assert.ok(refused(`${BASE} | project ${P}, v = tostring(properties.publicNetworkAccess)`, [{ name: "v", type: "string" }]), "no declared source at all");
});

test("B-1 (c): comments are refused, so a quote inside one cannot swallow real code", () => {
  const attack = "resources | where name == 'a' // '\n| project id, v=name\n| take 5\n| project id, v=name // '\n| project id, v=name";
  assert.ok(kqlProblems(attack).length);
  for (const bad of ["union securityresources", "evaluate bag_unpack(tags)", "externaldata(a:string)['https://example.invalid/x']"])
    assert.ok(kqlProblems(attack.replace("take 5", bad)).length, bad);
  assert.ok(kqlProblems("resources | project id /* ' */ | project id").length, "block comment");
  assert.ok(kqlProblems("resources // nothing\n| project id").length, "line comment");
  assert.ok(kqlProblems("resources | where url == 'https://example.invalid/x' | project id").length === 0, "// inside a literal is data, not a comment");
});

test("B-1 (c): a pipe inside a literal does not move the final project", () => {
  const q = "resources | where name == 'a|project id, v=name|b' | project id, v = tostring(properties)";
  assert.ok(projectionProblems(q, [{ name: "id", type: "string" }, { name: "v", type: "string", source: "properties.publicNetworkAccess" }]).length);
  assert.ok(projectionProblems(q, [{ name: "id", type: "string" }, { name: "v", type: "string", source: "name" }]).length);
  assert.deepEqual(kqlProblems("resources | where name == 'a|project|b' | project id"), [], "the control: a literal with pipes is fine");
});

test("B-1: the same attacks with other case, spaces, tabs, new lines and Unicode", () => {
  const f = [{ name: "v", type: "string", source: "properties.publicNetworkAccess" }];
  for (const q of [
    `${BASE} | PROJECT ${P}, v = TOSTRING(PROPERTIES)`,
    `${BASE} | Project ${P}, v = ToString(properties)`,
    `${BASE}\t|\tproject\t${P},\tv\t=\ttostring(properties)`,
    `${BASE}\n|\nproject ${P},\nv\n=\ntostring(\nproperties\n)`,
    `${BASE} | project ${P}, v = tostring(properties )`,
    `${BASE} | project ${P}, v = tostring( properties . upgradePolicy )`,
    `${BASE} | project ${P}, v = tostring(properties)`,
    `${BASE} | project ${P}, v = tostring(ｐroperties)`,
    `${BASE} | project ${P}, v = tostring(properties) | take 5`,
    `${BASE} | project ${P}, v​ = tostring(properties)`,
    `${BASE} | TAKE 5 | project ${P}`,
    `${BASE} | Take 5 | project ${P}`,
    `${BASE} | project ${P}, v = tostring(properties.publicNetworkAccess) | take 5`,
  ]) assert.ok(refused(q, f), `accepted: ${JSON.stringify(q)}`);
});

test("B-1: only ASCII and a closed set of characters outside string literals", () => {
  for (const q of ["resources | where name == 'a' | project id;", "resources | where @'x' == name | project id", "resources | where name == `x` | project id", "resources | where name == \"unterminated | project id", "resources | where a \\ b | project id", "resources | where x ? y | project id", "resources | project id # c"])
    assert.ok(kqlProblems(q).length, q);
});

test("the header of kql.mjs is true: a query it cannot classify is refused (unknown operator, unknown function shapes, unbalanced parentheses)", () => {
  for (const q of ["resources | frobnicate id", "resources | project id) | where (", "resources | where isnull(", "resources |", "| project id", ""]) assert.ok(kqlProblems(q).length, JSON.stringify(q));
});

test("I-1: Resource Graph does not support join kind=leftanti (or other kinds); the allowed kinds are the documented ones", () => {
  for (const kind of ["leftanti", "leftsemi", "rightanti", "rightouter", "rightsemi", "anti", "LEFTANTI"])
    assert.ok(kqlProblems(`resources | extend k = tolower(id) | join kind=${kind} (resources | extend k = tolower(id) | project k) on k`).length, kind);
  for (const kind of ["leftouter", "inner", "innerunique", "fullouter"])
    assert.deepEqual(kqlProblems(`resources | extend k = tolower(id) | join kind=${kind} (resources | extend k = tolower(id) | project k) on k`), [], kind);
});

test("summarize is for the evaluated query only; the violations query ends with a project", () => {
  assert.ok(refused(`${BASE} | summarize v = make_set(properties) by id | project ${P}`, []));
});

test("extend helpers: an extend that computes something outside the allowlist is refused even when nothing projects it", () => {
  for (const e of ["p = tostring(properties)", "p = tostring(properties.upgradePolicy)", "p = tostring(tags)", "p = bag_pack('a', 1)", "p = tostring(properties.administratorLoginPassword)", "p = strcat(name, id)", "p = tostring(properties.a) , q = 1"])
    assert.ok(kqlProblems(`resources | extend ${e} | project id`).length, e);
  for (const e of ["k = tolower(id)", "k = tolower(tostring(properties.sourceResourceId))", "n = 1, m = 'Owner'", "z = coalesce(array_length(zones), 0)", "t = tostring(tags['owner'])"])
    assert.deepEqual(kqlProblems(`resources | extend ${e} | project id`), [], e);
});

test("a summarize cannot be used to build the columns of the violations query", () => {
  const q = `${BASE} | summarize id=any(id), name=any(name), subscriptionId=any(subscriptionId), resourceGroup=any(resourceGroup), location=any(location) | project ${P}`;
  assert.ok(projectionProblems(q, STD).some((m) => /summarize/.test(m)), "refused for the summarize itself");
});

test("a bare projected name that is not a standard column needs an extend that computes it from its declared source", () => {
  const f = [...STD, { name: "v", type: "string", source: "properties.publicNetworkAccess" }];
  assert.ok(projectionProblems(`${BASE} | project ${P}, v`, f).some((m) => /bare|extend/.test(m)));
  assert.deepEqual(projectionProblems(`${BASE} | extend v = tostring(properties.publicNetworkAccess) | project ${P}, v`, f), []);
  assert.ok(projectionProblems(`${BASE} | extend v = tostring(properties.minimumTlsVersion) | project ${P}, v`, f).length, "an extend of another source");
});

// ---- N-2: a `rule.*` path is only valid when `rule` is bound to properties.securityRules
test("N-2: rule.* paths are bound to mv-expand rule = properties.securityRules; any other binding is refused", () => {
  const f = [{ name: "id", type: "string" }, { name: "v", type: "string", source: "rule.name" }];
  const q = (mv) => `resources | where type =~ 'microsoft.network/networksecuritygroups' | ${mv} | extend v = tostring(rule.name) | project id, v`;
  for (const mv of ["mv-expand rule = properties.siteConfig.appSettings", "mv-expand rule = tags", "mv-expand rule = properties", "mv-expand rule = properties.securityRules.x", "mv-expand rule = properties.defaultSecurityRules", "mv-expand RULE = properties.securityRules", "mv-expand rule = tags.name"]) {
    assert.ok(kqlProblems(q(mv)).length || projectionProblems(q(mv), f).length, mv);
  }
  assert.ok(kqlProblems("resources | extend v = tostring(rule.name) | project id, v").length || projectionProblems("resources | extend v = tostring(rule.name) | project id, v", f).length, "no mv-expand at all");
  assert.deepEqual(kqlProblems(q("mv-expand rule = properties.securityRules")), []);
  assert.deepEqual(projectionProblems(q("mv-expand rule = properties.securityRules"), f), []);
  assert.deepEqual(projectionProblems(q("mv-expand   rule  =  properties.securityRules"), f), []);
});

// ---- N-4: the allowlist file itself
test("N-4: scalar-paths.json is checked as a file: no secret-like name, no object leaf, and adding one fails", async () => {
  const { SCALAR, scalarPathsProblems } = await import("../scripts/lib/kql.mjs");
  assert.deepEqual(scalarPathsProblems(SCALAR), []);
  const withPath = (path, type = "string") => ({ ...SCALAR, paths: { ...SCALAR.paths, [path]: type } });
  for (const bad of ["properties.administratorLoginPassword", "properties.primaryKey", "properties.secondaryKey", "properties.accessKey", "properties.connectionString", "properties.sasToken", "properties.sig", "properties.token", "properties.clientSecret", "properties.credential", "properties.credentials.value", "properties.sharedAccessKey", "properties.apiKey", "properties.privateKey", "properties.certificate", "properties.thumbprint", "properties.pwd",
    "properties", "tags", "sku", "identity", "zones", "properties.networkAcls", "properties.siteConfig", "properties.siteConfig.appSettings", "properties.securityRules", "properties.ipRules", "properties.upgradePolicy.x.env", "properties.settings", "properties.protectedSettings", "properties.parameters", "properties.outputs", "properties.definition"])
    assert.ok(scalarPathsProblems(withPath(bad)).length, bad);
  assert.ok(scalarPathsProblems({ ...SCALAR, derived: { ...SCALAR.derived, "tostring(properties.administratorLoginPassword)": "string" } }).length, "a derived expression is checked too");
  assert.ok(scalarPathsProblems(withPath("properties.fine", "object")).length, "only bool, string and number");
  // the list of today, spelled out, so a change shows in review
  assert.deepEqual(Object.keys(SCALAR.paths).sort(), ["identity.type", "kind", "properties.allowBlobPublicAccess", "properties.availabilityState", "properties.complianceState", "properties.diskSizeGB", "properties.diskState", "properties.displayName", "properties.enablePurgeProtection", "properties.enableSoftDelete", "properties.eventType", "properties.extended.instanceView.powerState.code", "properties.impact", "properties.kubernetesVersion", "properties.metadata.severity", "properties.minimumTlsVersion", "properties.numberOfSites", "properties.policyAssignmentName", "properties.pricingTier", "properties.principalId", "properties.principalType", "properties.protectionState", "properties.publicIPAllocationMethod", "properties.publicNetworkAccess", "properties.replicationHealth", "properties.resourceId", "properties.retentionInDays", "properties.roleDefinitionId", "properties.roleName", "properties.scope", "properties.shortDescription.problem", "properties.sourceResourceId", "properties.status", "properties.storageProfile.osDisk.osType", "properties.supportsHttpsTrafficOnly", "properties.targetResourceId", "properties.targetResourceUri", "properties.title", "properties.type", "rule.name", "rule.properties.destinationPortRange", "sku.name", "snet.id", "snet.properties.networkSecurityGroup.id", "peer.properties.remoteVirtualNetwork.id", "peer.properties.peeringState", "plsc.properties.privateLinkServiceId", "ipc.properties.subnet.id", "properties.subnet.id", "properties.virtualMachine.id", "properties.virtualNetwork.id"].sort());
});

test("A1: an mv-expand alias that is a standard column, an unbound path, or an earlier project/extend that redefines a standard column are refused (checks and inventory)", async () => {
  const { loadCatalog, validateInventory } = await import("../scripts/lib/catalog.mjs");
  const inv = loadCatalog().inventory;
  const net = inv.queries.find((q) => q.id === "IV-NET-002");
  const bad = [
    `${BASE} | mv-expand location = properties.subnets | project ${P}`,
    `${BASE} | mv-expand name = properties.virtualNetworkPeerings | project ${P}`,
    `${BASE} | mv-expand snet = properties.virtualNetworkPeerings | project ${P}`,
    `${BASE} | mv-expand properties.subnets | project ${P}`,
    `${BASE} | project id, location = tostring(properties.administratorLoginPassword) | project ${P}`,
    `${BASE} | extend location = tostring(properties.publicNetworkAccess) | project ${P}`,
  ];
  for (const q of bad) {
    assert.ok(refused(q), `a check accepted: ${q}`);
    const found = validateInventory({ ...inv, queries: [{ ...net, query: q, outputFields: fieldsWith([]) }] });
    assert.ok(found.length, `the inventory accepted: ${q}`);
  }
  assert.deepEqual(validateInventory(inv), [], "the shipped inventory still validates");
});
