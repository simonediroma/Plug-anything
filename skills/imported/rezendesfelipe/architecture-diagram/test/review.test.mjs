// Independent review of PR 2+3 (verdict "with reservations"): the repros of the reviewer as tests, written before the fixes.
// 1 the tree page with truncation, 2 HTML in labels, 3 the severity source, 5 both levels of a UserObject in check, 6 a kind that is a
// property of Object.prototype.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { FIXTURE, run, tmp, topology, writeJson } from "./helpers.mjs";

const mods = async () => ({ ...(await import("../scripts/lib/build.mjs")), ...(await import("../scripts/lib/xml.mjs")), ...(await import("../scripts/lib/check.mjs")) });
const pagesOf = (xml, parseXml) => parseXml(xml).children.filter((c) => c.name === "diagram");
const cellsOf = (page) => {
  const out = [];
  const walk = (el) => { for (const c of el.children ?? []) { if (c.name === "mxCell") out.push({ ...c.attrs, el: c }); else if (c.name === "UserObject") { const inner = c.children.find((x) => x.name === "mxCell"); out.push({ ...inner.attrs, ...c.attrs, id: c.attrs.id, value: c.attrs.label, el: inner }); } else walk(c); } };
  walk(page);
  return out;
};
const isNode = (c) => c.vertex === "1" && /^n-/.test(c.id);
const manySubs = (n, { mg = true } = {}) => {
  const nodes = [{ id: "tenant", kind: "tenant", label: "Tenant Contoso", parent: null }];
  if (mg) nodes.push({ id: "mg", kind: "managementGroup", label: "Grupo Raiz", parent: "tenant" });
  for (let i = 1; i <= n; i++) nodes.push({ id: `s${i}`, kind: "subscription", label: `sub-${String(i).padStart(3, "0")}`, parent: mg ? "mg" : "tenant" });
  return { schemaVersion: 1, title: "t", nodes, edges: [], levels: [{ id: "L0", title: "Landscape", type: "tree", kinds: ["tenant", "managementGroup", "subscription"] }] };
};

// ---- 1. the tree page keeps the real node and draws ONE "+N more" child ----
for (const [name, opts, root] of [["a tenant with 200 subscriptions", { mg: false }, "Tenant Contoso"], ["a management group with 200 subscriptions", { mg: true }, "Grupo Raiz"]]) {
  test(`L0 truncation: ${name} keeps the real nodes with their labels and has exactly one "+N more" node with the right count`, async () => {
    const { buildDiagram, parseXml, checkDiagram } = await mods();
    const { xml } = buildDiagram(manySubs(200, opts), {});
    const page = pagesOf(xml, parseXml)[0];
    const cells = cellsOf(page);
    const nodes = cells.filter(isNode);
    assert.ok(nodes.length <= 80, `${nodes.length} nodes`);
    assert.ok(nodes.some((c) => c.value === "Tenant Contoso" && c.kind === "tenant"), "the tenant is drawn with its label");
    assert.ok(nodes.some((c) => c.value === root));
    const more = nodes.filter((c) => c.kind === "more");
    assert.equal(more.length, 1, `${more.length} "+N more" nodes`);
    const subs = nodes.filter((c) => c.kind === "subscription");
    assert.equal(subs.length + Number(more[0].omitted), 200, "every subscription is drawn or counted");
    assert.ok(!more.some((c) => /Tenant|Grupo/.test(c.value)));
    // the "+N more" node hangs from the real node that lost children, and no edge joins two "+N more" nodes
    const edges = cells.filter((c) => c.edge === "1");
    assert.ok(!edges.some((e) => e.source === more[0].id && e.target === more[0].id));
    assert.deepEqual(checkDiagram(xml, {}), []);
  });
}

test("L0 truncation: a large tree with several parents that lose children has one '+N more' per parent and still at most 80 nodes", async () => {
  const { buildDiagram, parseXml } = await mods();
  const t = manySubs(0);
  for (const g of ["a", "b", "c"]) { t.nodes.push({ id: `mg-${g}`, kind: "managementGroup", label: `MG ${g}`, parent: "mg" }); for (let i = 0; i < 60; i++) t.nodes.push({ id: `${g}${i}`, kind: "subscription", label: `s-${g}-${i}`, parent: `mg-${g}` }); }
  const { xml } = buildDiagram(t, {});
  const nodes = cellsOf(pagesOf(xml, parseXml)[0]).filter(isNode);
  assert.ok(nodes.length <= 80);
  const labels = nodes.filter((c) => c.kind !== "more").map((c) => c.value);
  for (const l of ["Tenant Contoso", "Grupo Raiz", "MG a", "MG b", "MG c"]) assert.ok(labels.includes(l), `${l} is drawn`);
  const drawnSubs = nodes.filter((c) => c.kind === "subscription").length;
  const omitted = nodes.filter((c) => c.kind === "more").reduce((s, c) => s + Number(c.omitted), 0);
  assert.equal(drawnSubs + omitted, 180);
});

// ---- 2. no markup from data reaches an html=1 label ----
const PAYLOADS = ['<img src="https://evil.example/beacon.png">', '<a href="javascript:alert(1)">click</a>', "<font color=red>red</font>", "<b onmouseover=x>b</b>", "</div><script>x</script>"];
test("HTML in data is written as text: the decoded label never holds a tag, in nodes, title, edge labels, badges, notes and tooltips", async () => {
  const { buildDiagram, parseXml, checkDiagram } = await mods();
  PAYLOADS.forEach((payload) => {
    const t = topology();
    t.title = payload;
    t.nodes.find((n) => n.id === "st-prod").label = payload;
    t.nodes.find((n) => n.id === "sub-hidden").badges = [{ kind: "info", text: payload.slice(0, 30) }];
    t.nodes.find((n) => n.id === "vnet-hub").attributes = { armId: `/subscriptions/00000000-0000-0000-0000-000000000001/${payload}` };
    t.edges[0].label = payload;
    t.notCovered = [payload];
    const { xml } = buildDiagram(t, { armIds: true });
    const root = parseXml(xml);
    const texts = [];
    const walk = (el) => { for (const [k, v] of Object.entries(el.attrs)) if (["label", "value", "tooltip"].includes(k)) texts.push(v); el.children.forEach(walk); };
    walk(root);
    assert.ok(texts.length > 20);
    for (const v of texts) assert.ok(!/<(?!br\s*\/?>)/i.test(v), `a tag reached a label: ${v.slice(0, 80)}`);
    assert.ok(texts.some((v) => v.includes("&lt;") || v.includes("&gt;")), "the angle brackets are written as entities of the html label");
    assert.deepEqual(checkDiagram(xml, { armIds: true }), []);
    assert.ok(!/<img|<a |<font|<script/i.test(xml.replace(/&lt;/g, "")), "not even as XML markup");
  });
});

test("check refuses a tag, or the entity of a tag, in a label, a value or a tooltip, and allows the line break of the generator", async () => {
  const { buildDiagram, checkDiagram } = await mods();
  const xml = buildDiagram(topology(), {}).xml;
  const at = xml.indexOf("</root>");
  const put = (cell) => xml.slice(0, at) + cell + xml.slice(at);
  const cell = (attrs) => `<mxCell id="mk1" ${attrs} style="rounded=1;html=1;" vertex="1" parent="1"><mxGeometry x="0" y="5000" width="10" height="10" as="geometry" /></mxCell>`;
  for (const raw of ["&lt;img src=&quot;https://evil.example/x.png&quot;&gt;", "&lt;a href=&quot;javascript:alert(1)&quot;&gt;x&lt;/a&gt;", "&lt;font color=&quot;#ff0000&quot;&gt;x&lt;/font&gt;"]) {
    const p = checkDiagram(put(cell(`value="${raw}"`)), { edited: true });
    assert.ok(p.some((m) => /mk1.*(markup|tag)/i.test(m)), `${raw}: ${JSON.stringify(p)}`);
  }
  const tip = `<UserObject id="mk2" label="a" tooltip="&lt;img src=x&gt;"><mxCell style="rounded=1;html=1;" vertex="1" parent="1"><mxGeometry x="0" y="5000" width="10" height="10" as="geometry" /></mxCell></UserObject>`;
  assert.ok(checkDiagram(put(tip), { edited: true }).some((m) => /mk2.*(markup|tag)/i.test(m)));
  assert.ok(!checkDiagram(put(cell('value="a&lt;br&gt;b"')), { edited: true }).some((m) => /mk1/.test(m)));
  assert.ok(!checkDiagram(put(cell('value="&amp;lt;img src=x&amp;gt;"')), { edited: true }).some((m) => /mk1/.test(m)), "the escaped form the generator writes is fine");
});

// ---- 3. the severity source is checked by hash, run id and counts ----
const sha = (b) => createHash("sha256").update(b).digest("hex");
function sevFiles({ runId = "r1", counts, summaryRun = runId, topologyRun = runId, findings }) {
  const dir = tmp();
  const a = { findings: findings ?? [{ id: "F-001", severity: "High" }, { id: "F-002", severity: "High" }, { id: "F-003", severity: "Low" }] };
  writeFileSync(join(dir, "assessment.json"), `${JSON.stringify(a)}\n`);
  const sum = { schema: "waf-severity-summary/1", runId: summaryRun, assessmentSha256: sha(readFileSync(join(dir, "assessment.json"))), counts: counts ?? { Critical: 0, High: 2, Medium: 0, Low: 1, Info: 0 }, findings: a.findings.map((f) => ({ id: f.id, severity: f.severity })) };
  writeJson(join(dir, "severity-summary.json"), sum);
  const t = topology();
  t.source = { runId: topologyRun };
  writeJson(join(dir, "topology.json"), t);
  return dir;
}
const buildWith = (dir, extra = []) => run(["build", "--topology", join(dir, "topology.json"), "--out", join(dir, "a.drawio"), "--severity-summary", join(dir, "severity-summary.json"), "--assessment", join(dir, "assessment.json"), "--force", ...extra]);
const badges = (dir) => (readFileSync(join(dir, "a.drawio"), "utf8").match(/role="severity-badge"/g) ?? []).length;

test("severity: a summary that matches by hash, run id and counts draws the badges, and the message says exactly what was checked", () => {
  const d = sevFiles({});
  const r = buildWith(d);
  assert.equal(r.code, 0, r.out);
  assert.ok(badges(d) >= 1);
  assert.match(r.out, /hash/i);
  assert.match(r.out, /run id/i);
  assert.match(r.out, /counts/i);
  assert.ok(!/validated severity summary/i.test(r.out), "the vague wording is gone");
});

test("severity: a summary of another run, with the right hash, draws no badge", () => {
  const d = sevFiles({ summaryRun: "r2", topologyRun: "r1" });
  const r = buildWith(d);
  assert.equal(r.code, 0, r.out);
  assert.equal(badges(d), 0);
  assert.match(r.out, /severity badges omitted/i);
  assert.match(r.out, /run id/i);
});

test("severity: false counts in the summary, with the right hash, draw no badge", () => {
  for (const counts of [{ Critical: 5, High: 0, Medium: 0, Low: 0, Info: 0 }, { Critical: 0, High: 2, Medium: 0, Low: 0, Info: 0 }, {}]) {
    const d = sevFiles({ counts });
    const r = buildWith(d);
    assert.equal(r.code, 0, r.out);
    assert.equal(badges(d), 0, JSON.stringify(counts));
    assert.match(r.out, /counts/i);
  }
});

test("severity: a badge of the topology that the summary does not support (a severity with count 0, or a larger count) is not drawn and is reported", () => {
  const d = sevFiles({ counts: { Critical: 0, High: 2, Medium: 0, Low: 1, Info: 0 } });
  const t = JSON.parse(readFileSync(join(d, "topology.json"), "utf8"));
  t.nodes.find((n) => n.id === "nsg-hub").badges = [{ kind: "severity", severity: "Critical", count: 1 }];
  t.nodes.find((n) => n.id === "sub-prod").badges = [{ kind: "severity", severity: "High", count: 9 }];
  writeJson(join(d, "topology.json"), t);
  const r = buildWith(d);
  assert.equal(r.code, 0, r.out);
  assert.equal(badges(d), 0);
  assert.match(r.out, /2 severity badge\(s\)/);
});

// ---- 5. check validates the UserObject wrapper and the inner cell ----
const wrap = (wrapperAttrs, innerAttrs) => `<UserObject id="uo1" ${wrapperAttrs}><mxCell ${innerAttrs} vertex="1" parent="1"><mxGeometry x="0" y="5000" width="10" height="10" as="geometry" /></mxCell></UserObject>`;
test("check: the style and the value of the inner mxCell are checked even when the UserObject has its own style and label", async () => {
  const { buildDiagram, checkDiagram } = await mods();
  const xml = buildDiagram(topology(), {}).xml;
  const at = xml.indexOf("</root>");
  const put = (cell) => xml.slice(0, at) + cell + xml.slice(at);
  const fake = ["AKIA", "IOSFODNN7", "EXAMPLE"].join("");
  const cases = [
    [wrap('label="a" style="rounded=1;"', 'style="image;image=https://evil.example/x.svg;"'), /external image/],
    [wrap('label="a" style="rounded=1;"', 'style="rounded=1;fillColor=#ff0000;"'), /color #ff0000/],
    [wrap('label="a" style="rounded=1;"', 'style="rounded=1;fontFamily=Comic Sans MS;"'), /font .*Comic Sans MS/],
    [wrap('label="a"', 'style="rounded=1;" value="' + fake + '"'), /secret/],
    [wrap('label="a"', 'style="rounded=1;" value="/subscriptions/00000000-0000-0000-0000-000000000001/resourceGroups/x"'), /ARM id/],
    [wrap('label="a"', 'style="rounded=1;" value="<x>"'.replace("<x>", "&lt;img src=x&gt;")), /markup|tag/],
    [wrap('label="a" style="rounded=1;"', 'style="rounded=1;" link="https://evil.example"'), /link/],
    [wrap('label="a" tooltip="x"', `style="rounded=1;" tooltip="/subscriptions/00000000-0000-0000-0000-000000000001/x"`), /ARM id/],
    [wrap(`label="a" style="image;image=img/lib/azure2/compute/Guessed.svg;"`, 'style="rounded=1;"'), /icon .*not in the closed map/],
  ];
  for (const [cell, re] of cases) {
    const p = checkDiagram(put(cell), { edited: true });
    assert.ok(p.some((m) => re.test(m)), `${re}: ${JSON.stringify(p)}`);
  }
});

// ---- 6. a kind that is a property of Object.prototype ----
test("kinds such as constructor, __proto__ and toString do not break the build: they are labeled boxes", async () => {
  const { buildDiagram, checkDiagram } = await mods();
  const { iconFor, ICONS } = await import("../scripts/lib/icons.mjs");
  for (const k of ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf"]) assert.equal(iconFor(k), null, k);
  assert.equal(Object.getPrototypeOf(ICONS), null);
  const t = topology();
  t.nodes.push({ id: "k1", kind: "constructor", label: "ctor", parent: "rg-np" }, { id: "k2", kind: "__proto__", label: "proto", parent: "rg-np" }, { id: "k3", kind: "toString", label: "ts", parent: "rg-np" });
  const { xml } = buildDiagram(t, {});
  assert.ok(!/image=function|image=\[object/.test(xml));
  assert.deepEqual(checkDiagram(xml, {}), []);
  const f = join(tmp(), "t.json");
  writeFileSync(f, JSON.stringify(t));
  assert.equal(run(["build", "--topology", f, "--out", join(tmp(), "o.drawio")]).code, 0);
  void FIXTURE;
});
