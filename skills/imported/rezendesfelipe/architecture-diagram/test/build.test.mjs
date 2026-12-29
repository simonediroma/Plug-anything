// Spec "Levels and caps", "Deterministic layout and stable ids", "Design system" (the file), "Icons". Written before the implementation.
import assert from "node:assert/strict";
import { test } from "node:test";
import { bigTopology, topology } from "./helpers.mjs";

const mods = async () => ({ ...(await import("../scripts/lib/build.mjs")), ...(await import("../scripts/lib/xml.mjs")), ...(await import("../scripts/lib/check.mjs")) });
const pagesOf = (xml, parseXml) => parseXml(xml).children.filter((c) => c.name === "diagram");
const cellsOf = (page) => {
  const out = [];
  const walk = (el) => { for (const c of el.children ?? []) { if (c.name === "mxCell") out.push({ ...c.attrs, el: c }); else if (c.name === "UserObject" || c.name === "object") { const inner = c.children.find((x) => x.name === "mxCell"); out.push({ ...inner.attrs, ...c.attrs, id: c.attrs.id, value: c.attrs.label, el: inner }); } else walk(c); } };
  walk(page);
  return out;
};
const isNode = (c) => c.vertex === "1" && /^n-/.test(c.id);
const isMore = (c) => /^n-more-/.test(c.id);

test("the small topology builds three levels: L0 landscape, one page per subscription (L1) and the network view (L2)", async () => {
  const { buildDiagram, parseXml } = await mods();
  const { xml, pages } = buildDiagram(topology(), { lang: "en" });
  const names = pagesOf(xml, parseXml).map((p) => p.attrs.name);
  assert.equal(names.length, pages.length);
  assert.ok(names[0].startsWith("L0"), names[0]);
  assert.ok(names.some((n) => n.startsWith("L1") && n.includes("sub-prod")));
  assert.ok(names.some((n) => n.startsWith("L1") && n.includes("sub-nonprod")));
  assert.ok(names.some((n) => n.startsWith("L2")));
});

test("the file is uncompressed mxfile XML with adaptiveColors none, the background of the design system, expanded edges and no comments", async () => {
  const { buildDiagram } = await mods();
  const { xml } = buildDiagram(topology(), {});
  assert.match(xml, /^<mxfile /);
  assert.match(xml, /adaptiveColors="none"/);
  assert.match(xml, /background="#0b1326"/);
  assert.ok(!xml.includes("<!--"));
  assert.match(xml, /fontFamily=Manrope/);
  assert.match(xml, /fontFamily=Space Grotesk/);
  assert.match(xml, /rounded=1/);
  for (const m of xml.matchAll(/<mxCell [^>]*edge="1"[^>]*>/g)) assert.ok(!m[0].endsWith("/>"), `edge cell is self-closing: ${m[0]}`);
  assert.ok(!/<mxCell [^>]*edge="1"[^>]*\/>/.test(xml));
});

test("two builds of the same topology are byte-identical, and so is a build of the topology with its lists in another order", async () => {
  const { buildDiagram } = await mods();
  const a = buildDiagram(topology(), { lang: "pt-BR" }).xml;
  const b = buildDiagram(topology(), { lang: "pt-BR" }).xml;
  assert.equal(a, b);
  const t = topology();
  t.nodes.reverse();
  t.edges.reverse();
  assert.equal(buildDiagram(t, { lang: "pt-BR" }).xml, a);
});

test("every coordinate is a multiple of 10 and ids are derived from the node ids, not from their order", async () => {
  const { buildDiagram, parseXml } = await mods();
  const { xml } = buildDiagram(topology(), {});
  for (const m of xml.matchAll(/<mxGeometry ([^>]*)\/>/g))
    for (const k of ["x", "y", "width", "height"]) {
      const x = new RegExp(`\\b${k}="(-?\\d+)"`).exec(m[1]);
      if (x) assert.equal(Number(x[1]) % 10, 0, `${k}=${x[1]}`);
    }
  const ids = pagesOf(xml, parseXml).flatMap((p) => cellsOf(p).map((c) => c.id));
  assert.ok(ids.some((i) => /^n-[0-9a-f]{10}$/.test(i)));
  const t = topology();
  t.nodes.unshift({ id: "zzz-new", kind: "microsoft.storage/storageaccounts", label: "new", parent: "rg-data" });
  const xml2 = buildDiagram(t, {}).xml;
  const ids2 = new Set(pagesOf(xml2, parseXml).flatMap((p) => cellsOf(p).map((c) => c.id)));
  const same = ids.filter((i) => /^n-[0-9a-f]{10}$/.test(i) && ids2.has(i));
  assert.ok(same.length >= 10, "adding a node keeps the ids of the others (a regeneration gives a minimal diff)");
});

test("a topology of 2,000 resources yields pages within the caps, '+N more' nodes with the omitted counts, at most 12 subscription pages plus an aggregate, and check passes", async () => {
  const { buildDiagram, parseXml, checkDiagram } = await mods();
  const t = bigTopology({ subs: 25, rgs: 4, perRg: 20 });
  assert.equal(t.nodes.filter((n) => n.kind.startsWith("microsoft.")).length, 2000);
  const { xml, pages } = buildDiagram(t, {});
  const ps = pagesOf(xml, parseXml);
  assert.equal(ps.length, pages.length);
  const l1 = ps.filter((p) => p.attrs.name.startsWith("L1"));
  assert.equal(l1.length, 13, "12 subscription pages and the aggregate");
  let omittedSeen = 0;
  for (const p of ps) {
    const cells = cellsOf(p);
    const nodes = cells.filter((c) => isNode(c));
    const edges = cells.filter((c) => c.edge === "1");
    assert.ok(nodes.length <= 80, `${p.attrs.name}: ${nodes.length} nodes`);
    assert.ok(edges.length <= 120, `${p.attrs.name}: ${edges.length} edges`);
    omittedSeen += cells.filter(isMore).reduce((s, c) => s + Number(c.omitted ?? 0), 0);
  }
  assert.ok(omittedSeen > 0, "the omitted counts are carried by the '+N more' nodes");
  assert.deepEqual(checkDiagram(xml, {}), []);
  // every resource of a drawn subscription is either drawn or counted in a "+N more" node of its page
  const page = l1.find((p) => p.attrs.name.includes("sub-01"));
  const cells = cellsOf(page);
  const drawn = cells.filter((c) => isNode(c) && !isMore(c) && c.kind && c.kind.startsWith("microsoft."));
  const more = cells.filter(isMore).filter((c) => c.scope === "resources").reduce((s, c) => s + Number(c.omitted), 0);
  assert.equal(drawn.length + more, 80, "80 resources under sub-01, each drawn or counted");
});

test("the aggregate page counts the subscriptions beyond the twelve largest", async () => {
  const { buildDiagram, parseXml } = await mods();
  const { xml } = buildDiagram(bigTopology({ subs: 15, rgs: 1, perRg: 2 }), {});
  const l1 = pagesOf(xml, parseXml).filter((p) => p.attrs.name.startsWith("L1"));
  assert.equal(l1.length, 13);
  const agg = cellsOf(l1.at(-1));
  assert.ok(agg.filter(isNode).length >= 3, "the 3 remaining subscriptions are drawn on the aggregate page");
});

test("an unknown kind is drawn as a labeled rounded box with no image, and a known kind gets its built-in Azure stencil", async () => {
  const { buildDiagram, parseXml } = await mods();
  const { xml } = buildDiagram(topology(), {});
  const all = pagesOf(xml, parseXml).flatMap(cellsOf);
  const unknown = all.find((c) => c.kind === "microsoft.example/things");
  assert.ok(unknown);
  assert.ok(!/image=/.test(unknown.style));
  assert.match(unknown.style, /rounded=1/);
  assert.match(unknown.value ?? unknown.label ?? "", /thing-01/);
  const storage = all.find((c) => c.kind === "microsoft.storage/storageaccounts");
  assert.match(storage.style, /image=img\/lib\/azure2\/storage\/Storage_Accounts\.svg/);
  assert.ok(!xml.includes("image=http"));
});

test("a level that selects no node still produces a page with the not-covered note, never an empty drawing", async () => {
  const { buildDiagram, parseXml } = await mods();
  const t = topology();
  t.levels[2].kinds = ["microsoft.network/privateendpoints"];
  const { xml } = buildDiagram(t, { lang: "en" });
  const l2 = pagesOf(xml, parseXml).find((p) => p.attrs.name.startsWith("L2"));
  assert.ok(l2);
  assert.ok(cellsOf(l2).some((c) => /^m-note/.test(c.id)));
});

test("L3 groups resources by an attribute when the level asks for it", async () => {
  const { buildDiagram, parseXml } = await mods();
  const t = topology();
  for (const n of t.nodes) if (n.kind.startsWith("microsoft.")) n.attributes = { ...(n.attributes ?? {}), workload: n.id.startsWith("vnet") ? "network" : "apps" };
  t.levels.push({ id: "L3", title: "Workload", type: "containers", kinds: ["microsoft.storage/storageaccounts", "microsoft.keyvault/vaults", "microsoft.compute/virtualmachines", "microsoft.network/virtualnetworks"], groupAttr: "workload" });
  const { xml } = buildDiagram(t, {});
  const l3 = pagesOf(xml, parseXml).find((p) => p.attrs.name.startsWith("L3"));
  assert.ok(l3);
  const labels = cellsOf(l3).map((c) => c.value ?? c.label ?? "");
  assert.ok(labels.some((v) => /apps/.test(v)) && labels.some((v) => /network/.test(v)));
});

test("severity badges: a letter and a count, drawn only when the caller says the severity source is valid", async () => {
  const { buildDiagram, parseXml } = await mods();
  const off = buildDiagram(topology(), { severity: false });
  const on = buildDiagram(topology(), { severity: true });
  const badges = (xml) => pagesOf(xml, parseXml).flatMap(cellsOf).filter((c) => c.role === "severity-badge");
  assert.equal(badges(off.xml).length, 0);
  assert.ok(badges(on.xml).length >= 2);
  const text = badges(on.xml).map((c) => c.value);
  assert.ok(text.some((v) => /^H\b.*2/.test(v)), JSON.stringify(text));
  assert.ok(text.some((v) => /^C\b.*1/.test(v)), JSON.stringify(text));
  assert.ok(off.notes.some((n) => /severity/i.test(n)));
});

test("a topology of 2,000 nodes is built twice with byte-identical output", async () => {
  const { buildDiagram } = await mods();
  const t = bigTopology({ subs: 25, rgs: 4, perRg: 20 });
  assert.equal(buildDiagram(t, {}).xml, buildDiagram(t, {}).xml);
});

test("labels longer than 60 characters are cut with an ellipsis, so check still passes", async () => {
  const { buildDiagram, checkDiagram } = await mods();
  const t = topology();
  t.nodes.find((n) => n.id === "st-prod").label = "a-very-long-resource-name-".repeat(5);
  const { xml } = buildDiagram(t, {});
  assert.deepEqual(checkDiagram(xml, {}), []);
  assert.match(xml, /…/);
});

test("ARM ids appear only with armIds: never in a label, and in a tooltip only when asked", async () => {
  const { buildDiagram } = await mods();
  assert.ok(!buildDiagram(topology(), {}).xml.includes("/subscriptions/"));
  const withIds = buildDiagram(topology(), { armIds: true }).xml;
  assert.match(withIds, /tooltip="\/subscriptions\/00000000-0000-0000-0000-000000000001\/resourceGroups\/rg-hub/);
  assert.ok(!/value="[^"]*\/subscriptions\//.test(withIds), "never in a label");
});

test("L2 keeps hub-spoke peerings within and across crowded subscriptions", async () => {
  const { buildDiagram, parseXml } = await mods();
  const t = bigTopology({ subs: 2, rgs: 1, perRg: 40 });
  const add = (id, sub) => t.nodes.push({ id, label: id, kind: "microsoft.network/virtualnetworks", parent: sub + "-rg-1" });
  add("vnet-hub", "sub-01");
  add("vnet-local", "sub-01");
  add("vnet-remote", "sub-02");
  for (const to of ["vnet-local", "vnet-remote"]) t.edges.push({ from: "vnet-hub", to, kind: "peering" });
  const { xml } = buildDiagram(t, {});
  const cells = cellsOf(pagesOf(xml, parseXml).find((p) => p.attrs.name.startsWith("L2")));
  const id = (label) => cells.find((c) => isNode(c) && c.value === label)?.id;
  for (const spoke of ["vnet-local", "vnet-remote"]) {
    assert.ok(id("vnet-hub") && id(spoke), spoke);
    assert.ok(cells.some((c) => c.edge === "1" && c.source === id("vnet-hub") && c.target === id(spoke)));
  }
  assert.equal(cells.filter(isMore).length, 2);
  t.nodes.reverse();
  t.edges.reverse();
  assert.equal(buildDiagram(t, {}).xml, xml);
});

test("one remaining L2 slot goes to the next ranked leaf when a new pair cannot fit", async () => {
  const { buildDiagram, parseXml } = await mods();
  const t = bigTopology({ subs: 1, rgs: 1, perRg: 40 });
  t.edges = [];
  for (let i = 0; i < 8; i++) {
    const id = "vnet-" + i;
    t.nodes.push({ id, label: id, kind: "microsoft.network/virtualnetworks", parent: "sub-01-rg-1" });
    if (i % 2) t.edges.push({ from: "vnet-" + (i - 1), to: id, kind: "peering" });
  }
  const { xml } = buildDiagram(t, {});
  const cells = cellsOf(pagesOf(xml, parseXml).find((p) => p.attrs.name.startsWith("L2")));
  assert.equal(cells.filter((c) => c.edge === "1").length, 3);
  assert.equal(cells.filter((c) => isNode(c) && /^vnet-/.test(c.value)).length, 6);
  assert.equal(cells.filter((c) => isNode(c) && /^res-/.test(c.value)).length, 1);
});

test("Azure paper overview groups resources and preserves all detail rows that fit", async () => {
  const { buildDiagram, checkDiagram, parseXml } = await mods();
  const t = bigTopology({ subs: 2, rgs: 2, perRg: 15 });
  t.source = { kind: "azure-waf-review", fixtures: true };
  const { xml } = buildDiagram(t, { lang: "pt-BR" });
  assert.deepEqual(checkDiagram(xml), []);
  const [overview, first] = pagesOf(xml, parseXml);
  assert.match(xml, /Visão geral da arquitetura/);
  assert.match(xml, /background="#ffffff"/);
  assert.equal(cellsOf(overview).filter((c) => c.edge).length, 2);
  assert.equal(cellsOf(first).filter((c) => c.value?.startsWith("res-")).length, 30);
  assert.equal(cellsOf(first).filter(isMore).length, 0);
  t.nodes.reverse();
  assert.equal(buildDiagram(t, { lang: "pt-BR" }).xml, xml);
});

test("Azure paper layout respects caps and keeps the original tree for large estates", async () => {
  const { buildDiagram, checkDiagram } = await mods();
  const t = bigTopology();
  t.source = { kind: "azure-waf-review" };
  const { xml, pages } = buildDiagram(t);
  assert.deepEqual(checkDiagram(xml), []);
  assert.ok(pages.every((p) => p.nodes <= 80 && p.edges <= 120));
  assert.doesNotMatch(xml, /Lines show administrative scope/);
});
