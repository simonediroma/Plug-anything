// The sealed inventory (collected/IV-*.jsonl, see collect.mjs collectInventory) as input of `waf.mjs topology`: real counts per subscription,
// resource group and type, the network resources and their relations. Nothing is inferred: what a query did not return is declared, never drawn.
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { PART_FILE } from "./seal.mjs";
import { lf, readRegular } from "./util.mjs";

/** Nodes (resource groups plus leaves) of one subscription: the diagram caps a page at 80 cells, and keeps a few for itself. */
export const PAGE_BUDGET = 70;
export const EDGE_BUDGET = 120;
export const EDGE_PRIORITY = ["peering", "privateEndpoint", "dnsLink", "nsg", "attach", "subnet"];
const INFRA = new Set(["microsoft.network/virtualnetworks", "microsoft.network/virtualnetworks/subnets", "microsoft.network/networksecuritygroups", "microsoft.network/azurefirewalls", "microsoft.network/virtualnetworkgateways", "microsoft.network/privateendpoints", "microsoft.network/privatednszones"]);
export const KIND = /^[a-z0-9.]+(\/[a-z0-9._-]+)*$/;
const PEERING = new Set(["Connected", "Disconnected", "Initiated"]);
const low = (s) => String(s ?? "").toLowerCase();
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const str = (v) => (typeof v === "string" && v ? v : null);

/** The lines of one sealed part. The name comes from the manifest, so it must be a part name; a line that is not JSON is an error, never skipped. `all`: rows without an `id` too. */
export function readPart(runDir, name, { all = false } = {}) {
  if (typeof name !== "string" || !PART_FILE.test(name)) throw new Error(`${JSON.stringify(name)} is not a sealed part name`);
  for (const f of [runDir, join(runDir, "collected")]) if (lstatSync(f).isSymbolicLink()) throw new Error(`${f} is a symbolic link: nothing is read through one`);
  const rows = lf(readRegular(join(runDir, "collected", name)).toString("utf8")).split("\n").filter(Boolean).map((l, i) => { try { return JSON.parse(l); } catch { throw new Error(`${name}: line ${i + 1} is not valid JSON`); } });
  return all ? rows : rows.filter((r) => r && typeof r.id === "string");
}

/** @returns {null|{rows: object, bad: object[], cut: string[], usable: boolean, totals: Map|null, resources: Map|null}} null when the manifest seals no inventory */
export function readInventory({ runDir, manifest }) {
  const inv = manifest.inventory;
  if (!inv) return null;
  const rows = {};
  const bad = [];
  const cut = [];
  for (const [id, e] of Object.entries(inv.entries ?? {}).sort(([x], [y]) => cmp(x, y))) {
    if (e.state !== "ok" && e.state !== "truncated") { bad.push({ id, reason: e.reason ?? e.state }); continue; }
    rows[id] = (e.parts ?? []).flatMap((p) => readPart(runDir, p.name, { all: true }));
    if (e.state === "truncated") cut.push(id);
  }
  const totals = rows["IV-CNT-002"] && !cut.includes("IV-CNT-002") ? new Map() : null;
  for (const r of totals ? rows["IV-CNT-002"] : []) if (str(r.subscriptionId) && Number.isFinite(r.n)) totals.set(low(r.subscriptionId), (totals.get(low(r.subscriptionId)) ?? 0) + r.n);
  // the per-subscription totals: IV-CNT-002 whole, else the sum of IV-CNT-001 when that one is whole too, else unknown
  let resources = totals;
  if (!resources && rows["IV-CNT-001"] && !cut.includes("IV-CNT-001")) {
    resources = new Map();
    for (const r of rows["IV-CNT-001"]) if (str(r.subscriptionId) && Number.isFinite(r.n)) resources.set(low(r.subscriptionId), (resources.get(low(r.subscriptionId)) ?? 0) + r.n);
  }
  return { rows, bad, cut, limits: inv.limits, usable: Object.keys(rows).length > 0, totals, resources };
}

/**
 * Adds the inventory to the maps of topology.mjs and decides what is drawn, per subscription, inside PAGE_BUDGET. Individual nodes that do
 * not fit are folded into "N resources of type X" nodes (findings mode) or left out and counted (dependencies mode); resource groups that
 * do not fit become one node. Every cut is returned in `stats` so the topology can state it.
 */
export function inventoryOverlay({ inv, mode, res, groups, subs, getSub, parseArmId, addRes, h8, T, fit, connectedIds }) {
  const R = inv.rows;
  const deps = mode === "dependencies";
  const gkOf = (sub, rg) => `${low(sub)}|${low(rg)}`;
  // Shared endpoints recur across links, ranking and the final edge lists.
  const nodeIds = new Map();
  const nodeOf = (k) => {
    if (!nodeIds.has(k)) nodeIds.set(k, `res:${h8(k)}`);
    return nodeIds.get(k);
  };
  const stats = { folded: 0, groupsOmitted: 0, groupResources: 0, unconnected: 0, skippedEdges: 0, unlisted: 0 };
  const skipped = new Set(); // an edge counts once, however many IP configurations repeat it
  // Cache successful lookups only. A missing endpoint may be created later.
  const resolved = new Map();
  const ensure = (armId, create) => {
    if (resolved.has(armId)) return resolved.get(armId);
    const p = parseArmId(armId);
    if (!p || p.scope !== "resource") return null;
    if (!res.has(p.key)) {
      if (!create || !subs.has(low(p.sub))) return null;
      addRes(p);
    }
    resolved.set(armId, p.key);
    return p.key;
  };
  for (const r of R["IV-CNT-001"] ?? []) if (str(r.subscriptionId)) getSub(r.subscriptionId);
  for (const r of R["IV-CNT-002"] ?? []) if (str(r.subscriptionId)) getSub(r.subscriptionId);
  for (const r of R["IV-NET-001"] ?? []) {
    const p = parseArmId(r.id);
    if (p) getSub(p.sub);
    const k = ensure(r.id, true);
    if (k && str(r.name) && !res.get(k).name) res.get(k).name = r.name;
  }

  // the relations (dependencies mode only: the findings view draws no edge)
  const E = new Map();
  const nics = new Map(); // subnet key -> Set of NIC keys
  const link = (a, b, kind, label = "", ca = false, cb = false) => {
    if (!str(a) || !str(b)) return;
    const ka = ensure(a, ca);
    const kb = ensure(b, cb);
    if (!ka || !kb) { skipped.add(`${a}|${b}|${kind}`.toLowerCase()); return; }
    if (ka !== kb) E.set(`${ka}|${kb}|${kind}|${label}`, { a: ka, b: kb, kind, label });
  };
  if (deps) {
    for (const r of R["IV-NET-002"] ?? []) { link(r.id, r.subnetId, "subnet", "", false, true); link(r.nsgId, r.subnetId, "nsg", "NSG", false, true); }
    for (const r of R["IV-NET-003"] ?? []) link(r.id, r.remoteVnetId, "peering", PEERING.has(r.peeringState) ? r.peeringState : "");
    for (const r of R["IV-NET-004"] ?? []) link(r.id, r.subnetId, "privateEndpoint", "", false, true);
    for (const r of R["IV-NET-005"] ?? []) link(r.id, r.targetId, "privateEndpoint", "private link", false, true);
    for (const r of R["IV-NET-006"] ?? []) {
      const what = { "microsoft.network/networkinterfaces": "NIC", "microsoft.network/azurefirewalls": "Firewall", "microsoft.network/virtualnetworkgateways": "Gateway" }[low(r.rtype)];
      if (!what) continue;
      link(r.id, r.subnetId, "attach", what, true, true);
      link(r.id, r.vmId, "attach", "VM", true, true);
      const n = ensure(r.id, false);
      const s = str(r.subnetId) ? ensure(r.subnetId, false) : null;
      if (n && s && what === "NIC") { if (!nics.has(s)) nics.set(s, new Set()); nics.get(s).add(n); }
    }
    for (const r of R["IV-NET-007"] ?? []) link(String(r.id ?? "").replace(/\/virtualnetworklinks\/[^/]+$/i, ""), r.vnetId, "dnsLink", "DNS");
  }
  const cand = [...E.values()];
  const conn = new Set([...cand.flatMap((e) => [nodeOf(e.a), nodeOf(e.b)]), ...(connectedIds ?? [])]);

  // what each resource group holds: the individual nodes, and counts per type for the rest
  const recs = new Map();
  const need = (gk) => { if (!recs.has(gk)) recs.set(gk, { gk, sub: groups.get(gk).sub, ind: [], agg: new Map(), total: 0, w: 0 }); return recs.get(gk); };
  const deg = new Map();
  for (const e of cand) for (const k of [e.a, e.b]) deg.set(k, (deg.get(k) ?? 0) + 1);
  const score = (k) => ((INFRA.has(res.get(k).kind) ? 2 : res.get(k).checks.size ? 1 : 0) * 1000) + Math.min(999, deg.get(k) ?? 0);
  for (const k of res.keys()) {
    if (deps && !conn.has(nodeOf(k))) { stats.unconnected++; continue; }
    const r = res.get(k);
    need(gkOf(r.sub, r.rg)).ind.push(k);
  }
  if (!deps) {
    for (const r of R["IV-CNT-001"] ?? []) {
      if (!str(r.subscriptionId) || !str(r.resourceGroup) || !str(r.type) || !Number.isFinite(r.n)) continue;
      getSub(r.subscriptionId);
      const gk = gkOf(r.subscriptionId, r.resourceGroup);
      if (!groups.has(gk)) groups.set(gk, { sub: r.subscriptionId, rg: r.resourceGroup });
      const rec = need(gk);
      const type = KIND.test(low(r.type)) ? low(r.type) : "unknown";
      rec.total += r.n;
      const rest = r.n - rec.ind.filter((k) => res.get(k).kind === type).length;
      if (rest > 0) rec.agg.set(type, (rec.agg.get(type) ?? 0) + rest);
    }
  }
  for (const rec of recs.values()) rec.w = rec.ind.reduce((a, k) => a + score(k), 0);

  // per subscription: fold the lowest-ranked individuals, then the lightest groups, until the page budget holds
  const bySub = new Map();
  for (const rec of recs.values()) { const s = low(rec.sub); if (!bySub.has(s)) bySub.set(s, []); bySub.get(s).push(rec); }
  const kept = new Set();
  const aggs = [];
  const rgKeep = new Set();
  const subDrawn = new Map();
  for (const [s, list] of [...bySub].sort(([x], [y]) => cmp(x, y))) {
    const over = { g: 0, n: 0 };
    const listed = list.reduce((a, r) => a + r.total, 0);
    const unlisted = !deps && inv.totals ? Math.max(0, (inv.totals.get(s) ?? 0) - listed) : 0;
    const cost = () => list.reduce((a, r) => a + 1 + r.ind.length + r.agg.size, 0) + (over.g ? 1 : 0) + (unlisted ? 1 : 0);
    const lowest = list.flatMap((r) => r.ind.map((k) => ({ r, k, sc: score(k) }))).sort((x, y) => x.sc - y.sc || cmp(x.k, y.k));
    let size = cost();
    let at = 0;
    const gone = new Set();
    while (size > PAGE_BUDGET && at < lowest.length) { // folding by a moving index and a running size: linear, not quadratic
      const { r, k } = lowest[at++];
      gone.add(k);
      stats.folded++;
      size--;
      if (!deps) { const t = KIND.test(res.get(k).kind) ? res.get(k).kind : "unknown"; if (!r.agg.has(t)) size++; r.agg.set(t, (r.agg.get(t) ?? 0) + 1); }
    }
    if (gone.size) for (const r of list) r.ind = r.ind.filter((k) => !gone.has(k));
    for (const r of [...list].sort((x, y) => x.w - y.w || cmp(x.gk, y.gk))) {
      if (cost() <= PAGE_BUDGET) break;
      list.splice(list.indexOf(r), 1);
      over.g++;
      over.n += r.total || r.ind.length;
    }
    const subId = `sub:${h8(s)}`;
    let drawn = 0;
    for (const r of list) {
      if (!r.ind.length && !r.agg.size) continue;
      rgKeep.add(r.gk);
      for (const k of r.ind) kept.add(k);
      drawn += r.ind.length + r.agg.size;
      for (const [type, n] of [...r.agg].sort(([x], [y]) => cmp(x, y))) aggs.push({ id: `agg:${h8(`${r.gk}|${type}`)}`, parent: `rg:${h8(r.gk)}`, kind: type, label: fit(T.aggType(n, type.split("/").slice(1).join("/") || type)), attributes: { aggregate: "true", count: String(n) } });
    }
    if (over.g) { stats.groupsOmitted += over.g; stats.groupResources += over.n; drawn++; aggs.push({ id: `agg:${h8(`${s}|groups`)}`, parent: subId, kind: "aggregate", label: fit(T.aggGroups(over.g, over.n)), attributes: { aggregate: "true", count: String(over.n) } }); }
    if (unlisted) { stats.unlisted += unlisted; drawn++; aggs.push({ id: `agg:${h8(`${s}|unlisted`)}`, parent: subId, kind: "aggregate", label: fit(T.aggUnlisted(unlisted)), attributes: { aggregate: "true", count: String(unlisted) } }); }
    subDrawn.set(s, drawn);
  }
  const rgTotals = new Map([...recs].filter(([, r]) => r.total).map(([gk, r]) => [gk, r.total]));
  const extra = new Map([...nics].filter(([k]) => kept.has(k)).map(([k, set]) => [k, { nics: String(set.size) }]));
  stats.skippedEdges = skipped.size;
  aggs.sort((x, y) => cmp(x.id, y.id));
  const asEdge = (e) => ({ from: nodeOf(e.a), to: nodeOf(e.b), kind: e.kind, ...(e.label ? { label: fit(e.label) } : {}) });
  return { kept, aggs, rgKeep, rgTotals, subTotals: inv.totals, subResources: inv.resources, subDrawn, extra, edges: cand.filter((e) => kept.has(e.a) && kept.has(e.b)).map(asEdge), allEdges: cand.map(asEdge), stats };
}
