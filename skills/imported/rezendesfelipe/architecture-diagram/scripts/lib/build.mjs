// The generator: a topology (data) becomes an uncompressed draw.io `mxfile`, one <diagram> page per view, with a layout computed here
// (never by the model), ids derived from a hash of the node id, coordinates in multiples of 10, expanded edge cells, html=1 labels,
// escaped entities and no XML comments. The same topology gives the same bytes (lists are sorted, nothing reads a clock or a random source).
import { createHash } from "node:crypto";
import { architectureLayout } from "./architecture.mjs";
import { PAPER, BADGE_COLORS, SEVERITY_BADGES, SEVERITY_ORDER, THEME, themeProblems } from "./theme.mjs";
import { TEXT } from "./i18n.mjs";
import { iconFor } from "./icons.mjs";
import { MAX_LABEL, validateTopology } from "./topology.mjs";
import { esc } from "./xml.mjs";

export const NODE_CAP = 80;
export const EDGE_CAP = 120;
export const GEN_HOST = "architecture-diagram";
export const HASH_ATTR = "generatorHash";
const MAX_PAGES_DEFAULT = 12;
const sha = (s) => createHash("sha256").update(s).digest("hex");
const h10 = (s) => sha(s).slice(0, 10);
const snap = (v) => Math.round(v / 10) * 10;
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byLabel = (a, b) => cmp(a.label.toLowerCase(), b.label.toLowerCase()) || cmp(a.id, b.id);
export const cut = (s, max = MAX_LABEL) => { const a = [...String(s)]; return a.length > max ? `${a.slice(0, max - 1).join("")}…` : a.join(""); };
const lower = (s) => String(s).toLowerCase();

// ---------- styles (every color is a token of the design system) ----------
const style = (t) => {
  const font = (f, size, bold = false) => `fontFamily=${f};fontSize=${size};${bold ? "fontStyle=1;" : ""}fontColor=${t.text};`;
  return {
    title: `text;html=1;align=left;verticalAlign=middle;strokeColor=none;fillColor=none;${font(t.fontHeading, 18, true)}`,
    note: `text;html=1;align=left;verticalAlign=top;whiteSpace=wrap;strokeColor=none;fillColor=none;fontFamily=${t.fontBody};fontSize=11;fontColor=${t.textSecondary};`,
    node: (hi) => `rounded=1;arcSize=8;whiteSpace=wrap;html=1;fillColor=${t.surface};strokeColor=${hi ? t.accent : t.border};${hi ? "strokeWidth=2;" : ""}${font(t.fontBody, 12)}`,
    box: `rounded=1;arcSize=8;whiteSpace=wrap;html=1;fillColor=${t.surface2};strokeColor=${t.border};${font(t.fontBody, 11)}`,
    more: `rounded=1;arcSize=8;whiteSpace=wrap;html=1;dashed=1;fillColor=${t.surface};strokeColor=${t.accents[1]};${font(t.fontBody, 11)}`,
    icon: (path) => `image;aspect=fixed;html=1;points=[];align=center;verticalLabelPosition=bottom;verticalAlign=top;${font(t.fontBody, 11)}image=${path};`,
    container: `swimlane;startSize=30;html=1;rounded=1;arcSize=4;whiteSpace=wrap;fillColor=${t.surface};swimlaneFillColor=${t.background};strokeColor=${t.border};${font(t.fontHeading, 13, true)}`,
    legend: `swimlane;startSize=30;html=1;rounded=1;arcSize=4;whiteSpace=wrap;fillColor=${t.surface2};swimlaneFillColor=${t.surface};strokeColor=${t.border};${font(t.fontHeading, 12, true)}`,
    legendText: `text;html=1;align=left;verticalAlign=middle;strokeColor=none;fillColor=none;fontFamily=${t.fontBody};fontSize=11;fontColor=${t.textSecondary};`,
    edge: `edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=block;endSize=8;strokeColor=${t.accents[1]};fontColor=${t.textSecondary};fontSize=10;fontFamily=${t.fontBody};`,
    contain: `edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=none;strokeColor=${t.border};fontColor=${t.textSecondary};fontSize=10;fontFamily=${t.fontBody};`,
    severity: (b) => `rounded=1;arcSize=30;html=1;fillColor=${b.fill};strokeColor=${b.fill};fontColor=${b.text};fontStyle=1;fontSize=11;fontFamily=${t.fontBody};`,
    info: `rounded=1;arcSize=30;html=1;fillColor=${t.surface2};strokeColor=${t.accent};fontColor=${t.text};fontSize=10;fontFamily=${t.fontBody};`,
  };
};

// ---------- one page of cells ----------
class Page {
  constructor(name) { this.name = name; this.cells = []; this.ids = new Set(); this.top = []; }
  add(cell) {
    if (this.ids.has(cell.id)) throw new Error(`cell id collision on page "${this.name}": ${cell.id} (two ids hash to the same cell id)`);
    this.ids.add(cell.id);
    this.cells.push(cell);
    return cell;
  }
  get nodes() { return this.cells.filter((c) => !c.edge && /^n-/.test(c.id)).length; }
  get edges() { return this.cells.filter((c) => c.edge).length; }
}

function prep(t) {
  const byId = new Map(t.nodes.map((n) => [n.id, n]));
  const kids = new Map(t.nodes.map((n) => [n.id, []]));
  for (const n of t.nodes) if (n.parent !== null && n.parent !== undefined) kids.get(n.parent).push(n);
  for (const a of kids.values()) a.sort(byLabel);
  const roots = t.nodes.filter((n) => n.parent === null || n.parent === undefined).sort(byLabel);
  const descendants = (id) => { const out = []; const st = [...(kids.get(id) ?? [])].reverse(); while (st.length) { const n = st.pop(); out.push(n); for (const c of [...kids.get(n.id)].reverse()) st.push(c); } return out; };
  const ancestorOf = (n, pred, stopId = null) => { let p = n.parent; while (p !== null && p !== undefined) { const a = byId.get(p); if (pred(a)) return a; if (a.id === stopId) return null; p = a.parent; } return null; };
  return { byId, kids, roots, descendants, ancestorOf, edges: [...(t.edges ?? [])].sort((a, b) => cmp(a.from, b.from) || cmp(a.to, b.to) || cmp(a.kind, b.kind) || cmp(a.label ?? "", b.label ?? "")) };
}

/** The severity of a node: the highest letter and the total count of its severity badges (null when it has none). */
function sevOf(n) {
  const s = (n.badges ?? []).filter((b) => b.kind === "severity" && b.count > 0);
  if (!s.length) return null;
  const top = SEVERITY_ORDER.find((k) => s.some((b) => b.severity === k));
  return { severity: top, count: s.reduce((a, b) => a + b.count, 0), weight: s.reduce((a, b) => a + b.count * { Critical: 1000, High: 100, Medium: 10, Low: 1, Info: 0 }[b.severity], 0) };
}

class Ctx {
  constructor(t, opts, tokens) { this.t = t; this.opts = opts; this.tok = tokens; this.st = style(tokens); this.tx = TEXT[opts.lang ?? "en"]; this.notes = []; this.badgesDrawn = false; this.P = prep(t); }
}

// ---------- cells ----------
function nodeCell(ctx, page, n, { parent = "1", x, y, w, h, icon = false, hi = false }) {
  const path = icon ? iconFor(n.kind) : null;
  const attrs = { kind: n.kind };
  const extra = Object.entries(n.attributes ?? {}).filter(([k]) => k !== "armId" && !["id", "label", "kind", "role", "omitted", "scope", "tooltip", "parent"].includes(k)).sort((a, b) => cmp(a[0], b[0]));
  for (const [k, v] of extra) attrs[k] = v;
  if (ctx.opts.armIds && n.attributes?.armId) attrs.tooltip = n.attributes.armId;
  const cell = page.add({ id: `n-${h10(n.id)}`, parent, x, y, w: path ? 60 : w, h: path ? 60 : h, label: cut(n.label), style: path ? ctx.st.icon(path) : hi ? ctx.st.node(true) : ctx.st.node(false), attrs });
  if (!path && icon) cell.style = ctx.st.box; // an unknown kind in a leaf slot: a labeled rounded box, never a guessed shape
  addBadges(ctx, page, n, cell);
  return cell;
}

function addBadges(ctx, page, n, cell) {
  const sev = ctx.opts.severity ? sevOf(n) : null;
  if (sev) {
    const b = SEVERITY_BADGES[sev.severity];
    ctx.badgesDrawn = true;
    page.add({ id: `b-${h10(`sev|${n.id}`)}`, parent: cell.parent, x: snap(cell.x + cell.w - 20), y: snap(cell.y - 10), w: 50, h: 20, label: `${b.letter} ${sev.count}`, style: ctx.st.severity(b), attrs: { role: "severity-badge", severity: sev.severity } });
  }
  const info = (n.badges ?? []).filter((b) => b.kind === "info");
  info.forEach((b, i) => {
    const w = Math.max(60, snap(b.text.length * 7 + 20));
    page.add({ id: `b-${h10(`info|${n.id}|${i}`)}`, parent: cell.parent, x: snap(cell.x - 10), y: snap(cell.y + cell.h - 10 + i * 20), w, h: 20, label: cut(b.text, 30), style: ctx.st.info, attrs: { role: "info-badge" } });
  });
}

function moreCell(ctx, page, key, count, scope, label, pos) {
  return page.add({ id: `n-more-${h10(key)}`, parent: pos.parent ?? "1", x: pos.x, y: pos.y, w: pos.w ?? 140, h: pos.h ?? 50, label: cut(label), style: ctx.st.more, attrs: { kind: "more", omitted: String(count), scope } });
}

function edgeCells(ctx, page, edges, contain = false) {
  const used = new Map();
  let dropped = 0;
  for (const e of edges) {
    if (page.edges >= EDGE_CAP) { dropped++; continue; }
    const base = `e-${h10(`${e.from}|${e.to}|${e.kind}|${e.label ?? ""}`)}`;
    const k = used.get(base) ?? 0;
    used.set(base, k + 1);
    page.add({ id: k ? `${base}-${k + 1}` : base, edge: true, parent: "1", source: e.sourceCell, target: e.targetCell, label: e.label ? cut(e.label) : "", style: contain ? ctx.st.contain : ctx.st.edge });
  }
  return dropped;
}

// ---------- tree levels (L0) ----------
const NW = 160, NH = 60, HG = 20, VG = 60, VGAP_LEAF = 30, COLS = 6;

function treePage(ctx, level) {
  const { P } = ctx;
  const kinds = level.kinds ? new Set(level.kinds.map(lower)) : null;
  const inSet = (n) => !kinds || kinds.has(lower(n.kind));
  const nodes = ctx.t.nodes.filter(inSet);
  const parentIn = new Map();
  for (const n of nodes) { let p = n.parent; let r = null; while (p !== null && p !== undefined) { const a = P.byId.get(p); if (inSet(a)) { r = a.id; break; } p = a.parent; } parentIn.set(n.id, r); }
  const kidsIn = new Map(nodes.map((n) => [n.id, []]));
  const roots = [];
  for (const n of [...nodes].sort(byLabel)) { const pid = parentIn.get(n.id); if (pid === null) roots.push(n); else kidsIn.get(pid).push(n); }
  const order = [];
  const q = [...roots];
  for (let i = 0; i < q.length; i++) { order.push(q[i]); q.push(...kidsIn.get(q[i].id)); }
  // the budget: K nodes drawn plus one "+N more" node per parent that lost children (and one for lost roots)
  const analyse = (K) => {
    const inc = new Set(order.slice(0, K).map((n) => n.id));
    const lost = new Map();
    let rootLost = 0;
    for (const n of order.slice(K)) { let a = parentIn.get(n.id); while (a !== null && !inc.has(a)) a = parentIn.get(a); if (a === null) rootLost++; else lost.set(a, (lost.get(a) ?? 0) + 1); }
    return { inc, lost, rootLost, extra: lost.size + (rootLost ? 1 : 0) };
  };
  let K = Math.min(order.length, NODE_CAP);
  let A = analyse(K);
  while (K + A.extra > NODE_CAP) { K--; A = analyse(K); }
  const page = new Page(`${level.id} · ${cut(level.title, 40)}`);
  if (!K) { page.empty = true; return page; }
  const tree = (n) => ({ n, children: kidsIn.get(n.id).filter((c) => A.inc.has(c.id)).map(tree), lost: A.lost.get(n.id) ?? 0 });
  const top = roots.filter((n) => A.inc.has(n.id)).map(tree);
  // expand "+N more" as a pseudo child so the layout treats it like a leaf
  const withMore = (t) => { t.children.forEach(withMore); if (t.lost) t.children.push({ isMore: true, more: t.lost, key: `${t.n.id}|more`, children: [] }); };
  top.forEach(withMore);
  if (A.rootLost) top.push({ isMore: true, more: A.rootLost, key: "root|more", children: [] });
  const memo = new Map();
  const measure = (t) => {
    if (memo.has(t)) return memo.get(t);
    const nonLeaf = t.children.filter((c) => c.children.length);
    const leaves = t.children.filter((c) => !c.children.length);
    const ms = nonLeaf.map(measure);
    const rowW = ms.length ? ms.reduce((a, m) => a + m.w, 0) + HG * (ms.length - 1) : 0;
    const rowH = ms.length ? Math.max(...ms.map((m) => m.h)) : 0;
    const cols = Math.min(COLS, leaves.length);
    const rows = cols ? Math.ceil(leaves.length / cols) : 0;
    const lw = cols ? cols * NW + (cols - 1) * HG : 0;
    const lh = rows ? rows * NH + (rows - 1) * VGAP_LEAF : 0;
    const r = { w: Math.max(NW, rowW, lw), h: NH + (t.children.length ? VG : 0) + rowH + (ms.length && leaves.length ? VG : 0) + lh, nonLeaf, leaves, rowW, rowH, cols, lw };
    memo.set(t, r);
    return r;
  };
  const cellOf = new Map();
  const place = (t, x0, y0) => {
    const m = measure(t);
    const x = x0 + snap((m.w - NW) / 2);
    const isRoot = !t.isMore && parentIn.get(t.n.id) === null;
    let cell;
    if (t.isMore) cell = moreCell(ctx, page, `${page.name}|${t.key}`, t.more, "nodes", ctx.tx.more(t.more), { x, y: y0, w: NW, h: NH });
    else cell = nodeCell(ctx, page, t.n, { x, y: y0, w: NW, h: NH, hi: isRoot });
    cellOf.set(t, cell);
    let cy = y0 + NH + VG;
    if (m.nonLeaf.length) {
      let cx = x0 + snap((m.w - m.rowW) / 2);
      for (const c of m.nonLeaf) { place(c, cx, cy); cx += measure(c).w + HG; }
      cy += m.rowH + VG;
    }
    const lx = x0 + snap((m.w - m.lw) / 2);
    m.leaves.forEach((c, i) => place(c, lx + (i % m.cols) * (NW + HG), cy + Math.floor(i / m.cols) * (NH + VGAP_LEAF)));
  };
  let cx = 20;
  let maxH = 0;
  for (const t of top) { place(t, cx, 70); cx += measure(t).w + HG; maxH = Math.max(maxH, measure(t).h); }
  page.bottom = 70 + maxH;
  // hierarchy connectors, then the topology's own edges between drawn nodes
  const contain = [];
  const walk = (t) => { for (const c of t.children) { contain.push({ from: t.isMore ? t.key : t.n.id, to: c.isMore ? c.key : c.n.id, kind: "contains", sourceCell: cellOf.get(t).id, targetCell: cellOf.get(c).id }); walk(c); } };
  top.forEach(walk);
  let dropped = edgeCells(ctx, page, contain, true);
  const idCell = new Map([...cellOf].filter(([t]) => !t.isMore).map(([t, c]) => [t.n.id, c.id]));
  const own = P.edges.filter((e) => idCell.has(e.from) && idCell.has(e.to)).map((e) => ({ ...e, sourceCell: idCell.get(e.from), targetCell: idCell.get(e.to) }));
  dropped += edgeCells(ctx, page, own);
  if (dropped) ctx.notes.push(`${page.name}: ${dropped} edge(s) beyond the cap of ${EDGE_CAP} are not drawn`);
  return page;
}

// ---------- container levels (L1, L2, L3) ----------
const SLOT_W = 140, SLOT_H = 100;
const SHELF_W = 1600;

function groupLayout(ctx, page, groups, parentId, x0, y0, avail) {
  // groups: [{key, node?, label, shown:[leaf], more:int, leavesTotal}] in drawing order; returns {w, h}
  const boxes = groups.map((g) => {
    const slots = g.shown.length + (g.more ? 1 : 0);
    const cols = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(slots))));
    const rows = Math.ceil(slots / cols);
    return { g, cols, w: cols * SLOT_W + 20, h: 30 + rows * SLOT_H + 20 };
  });
  let x = x0, y = y0, rowH = 0, maxW = 0;
  for (const b of boxes) {
    if (x > x0 && x - x0 + b.w > avail) { x = x0; y += rowH + 30; rowH = 0; }
    const g = b.g;
    const box = g.node
      ? page.add({ id: `n-${h10(g.node.id)}`, parent: parentId, x, y, w: b.w, h: b.h, label: cut(g.label), style: ctx.st.container, attrs: { kind: g.node.kind, ...(ctx.opts.armIds && g.node.attributes?.armId ? { tooltip: g.node.attributes.armId } : {}) } })
      : page.add({ id: `n-g-${h10(`${page.name}|${g.key}`)}`, parent: parentId, x, y, w: b.w, h: b.h, label: cut(g.label), style: ctx.st.container, attrs: { kind: "group" } });
    if (g.node) addBadges(ctx, page, g.node, box);
    g.shown.forEach((leaf, i) => {
      const col = i % b.cols, row = Math.floor(i / b.cols);
      const ix = 10 + col * SLOT_W, iy = 40 + row * SLOT_H;
      const known = iconFor(leaf.kind);
      const cell = nodeCell(ctx, page, leaf, known ? { parent: box.id, x: ix + 40, y: iy, icon: true } : { parent: box.id, x: ix + 10, y: iy, w: 120, h: 50, icon: true });
      ctx.cellOfNode.set(leaf.id, cell.id);
    });
    if (g.more) {
      const i = g.shown.length;
      moreCell(ctx, page, `${page.name}|${g.key}|more`, g.more, "resources", ctx.tx.more(g.more), { parent: box.id, x: 10 + (i % b.cols) * SLOT_W + 10, y: 40 + Math.floor(i / b.cols) * SLOT_H, w: 120, h: 50 });
    }
    x += b.w + 30;
    rowH = Math.max(rowH, b.h);
    maxW = Math.max(maxW, x - 30 - x0);
  }
  return { w: maxW, h: boxes.length ? y + rowH - y0 : 0 };
}

/** Which groups and leaves fit in the budget of one page. Deterministic: groups by findings, then size, then label. */
function chooseGroups(ctx, groups, reserve) {
  const weight = (g) => g.leaves.reduce((a, l) => a + (sevOf(l)?.weight ?? 0), 0);
  const ordered = [...groups].sort((a, b) => weight(b) - weight(a) || b.leaves.length - a.leaves.length || byLabel({ label: a.label, id: a.key }, { label: b.label, id: b.key }));
  const chosen = [];
  let used = 0;
  const avail = NODE_CAP - reserve - 1; // one cell is kept for a "+N more groups" node
  let hidden = 0, hiddenLeaves = 0;
  for (const g of ordered) {
    const leaves = [...g.leaves].sort((a, b) => (sevOf(b)?.weight ?? 0) - (sevOf(a)?.weight ?? 0) || byLabel(a, b));
    const slots = ctx.tok === PAPER && reserve === 1 ? Math.max(8, avail - used - 1 - 2 * (ordered.length - chosen.length - 1)) : 8;
    const shown = leaves.length <= slots ? leaves : leaves.slice(0, slots - 1);
    const need = 1 + shown.length + (leaves.length > shown.length ? 1 : 0);
    if (used + need <= avail) { chosen.push({ ...g, leaves, shown, more: leaves.length - shown.length }); used += need; }
    else { hidden++; hiddenLeaves += leaves.length; }
  }
  if (hidden === 0) { /* the reserved cell was not needed */ }
  return { chosen, hidden, hiddenLeaves };
}

// Reserve complete pairs only within the groups and slot counts already budgeted.
// Edges are sorted by topology id, so reversing the input cannot change the selection.
function keepPeerings(groups, edges) {
  const owner = new Map();
  const selected = new Map();
  for (const group of groups) {
    selected.set(group, new Set());
    for (const leaf of group.leaves) owner.set(leaf.id, group);
  }
  for (const { kind, from, to } of edges) {
    if (kind !== "peering" || from === to) continue;
    const a = owner.get(from), b = owner.get(to);
    if (!a || !b) continue;
    const left = selected.get(a), right = selected.get(b);
    const needLeft = left.has(from) ? 0 : 1;
    const needRight = right.has(to) ? 0 : 1;
    if (left.size + needLeft + (a === b ? needRight : 0) > a.shown.length ||
        right.size + needRight > b.shown.length) continue;
    left.add(from);
    right.add(to);
  }
  for (const [group, ids] of selected) {
    if (!group.more || !ids.size) continue;
    for (const leaf of group.shown) {
      if (ids.size === group.shown.length) break;
      ids.add(leaf.id);
    }
    group.shown = group.leaves.filter((leaf) => ids.has(leaf.id));
  }
}

function containersPage(ctx, level, per, name) {
  const { P } = ctx;
  const kinds = level.kinds ? new Set(level.kinds.map(lower)) : null;
  const scope = per ? P.descendants(per.id) : ctx.t.nodes;
  const hasKids = (n) => P.kids.get(n.id).length > 0;
  const leaves = scope.filter((n) => n.kind !== level.groupKind && (kinds ? kinds.has(lower(n.kind)) : !hasKids(n)));
  const groups = new Map();
  for (const l of leaves) {
    let key, label, node = null;
    if (level.groupAttr) { const v = l.attributes?.[level.groupAttr]; key = `attr:${v ?? ""}`; label = v ?? ctx.tx.noGroup; }
    else {
      const a = level.groupKind ? P.ancestorOf(l, (x) => x.kind === level.groupKind, per?.id ?? null) : null;
      if (a) { key = a.id; label = a.label; node = a; } else { key = "none"; label = ctx.tx.noGroup; }
    }
    if (!groups.has(key)) groups.set(key, { key, label, node, leaves: [] });
    groups.get(key).leaves.push(l);
  }
  const page = new Page(name);
  ctx.cellOfNode = new Map();
  if (!groups.size) { page.empty = true; page.bottom = 70; return page; }
  const { chosen, hidden, hiddenLeaves } = chooseGroups(ctx, [...groups.values()], per ? 1 : 0);
  if (level.id === "L2") keepPeerings(chosen, P.edges);
  let parentId = "1";
  let ox = 20, oy = 70, availW = SHELF_W;
  let outer = null;
  if (per) {
    outer = page.add({ id: `n-${h10(per.id)}`, parent: "1", x: 20, y: 70, w: 100, h: 100, label: cut(per.label), style: ctx.st.container, attrs: { kind: per.kind, ...(ctx.opts.armIds && per.attributes?.armId ? { tooltip: per.attributes.armId } : {}) } });
    parentId = outer.id; ox = 20; oy = 40; availW = SHELF_W - 40;
  }
  const detail = ctx.tok === PAPER && per?.kind === "subscription" && level.groupKind === "resourceGroup";
  const arch = detail && architectureLayout(ctx, page, { cut, nodeCell, edgeCells, moreCell });
  if (detail) {
    arch.heading(cut(per.label, 45) + "   |   Azure", ctx.opts.lang === "pt-BR" ? "Serviços por grupo de recursos" : "Services by resource group");
    outer.label = ctx.opts.lang === "pt-BR" ? "Grupos de recursos" : "Resource groups";
    outer.y = 100;
    outer.style = ctx.st.container.replace("startSize=30", "startSize=40;align=left;spacingLeft=12");
    oy = 60;
  }
  const size = detail ? arch.details(chosen, parentId, ox, oy, availW) : groupLayout(ctx, page, chosen, parentId, ox, oy, availW);
  let w = size.w, h = size.h;
  if (hidden) {
    const y = oy + h + (h ? 30 : 0);
    moreCell(ctx, page, `${name}|groups|more`, hidden, "groups", ctx.tx.moreGroups(hidden, hiddenLeaves), { parent: parentId, x: ox, y, w: 280, h: 50 });
    h = y + 50 - oy; w = Math.max(w, 280);
  }
  if (outer) { outer.w = snap(w + 40); outer.h = snap(h + 40 + 20); addBadges(ctx, page, per, outer); page.bottom = outer.y + outer.h; }
  else page.bottom = oy + h;
  if (detail) arch.legend(page.bottom + 20);
  // the topology's own edges between leaves that are drawn
  const own = P.edges.filter((e) => ctx.cellOfNode.has(e.from) && ctx.cellOfNode.has(e.to)).map((e) => ({ ...e, sourceCell: ctx.cellOfNode.get(e.from), targetCell: ctx.cellOfNode.get(e.to) }));
  const dropped = edgeCells(ctx, page, own);
  if (dropped) ctx.notes.push(`${name}: ${dropped} edge(s) beyond the cap of ${EDGE_CAP} are not drawn`);
  return page;
}

function subscriptionsOverflowPage(ctx, level, rest) {
  const page = new Page(`${level.id} · ${cut(ctx.tx.others, 40)}`);
  const per = [...rest];
  const avail = NODE_CAP - 1;
  const shown = per.slice(0, avail);
  const left = per.length - shown.length;
  const cols = 6;
  shown.forEach(({ n, count }, i) => {
    const label = cut(`${n.label} · ${count}`);
    const cell = page.add({ id: `n-${h10(n.id)}`, parent: "1", x: 20 + (i % cols) * 180, y: 70 + Math.floor(i / cols) * 90, w: 160, h: 60, label, style: ctx.st.node(false), attrs: { kind: n.kind } });
    addBadges(ctx, page, n, cell);
  });
  const rows = Math.ceil(shown.length / cols);
  if (left) moreCell(ctx, page, `${page.name}|subs|more`, left, "subscriptions", ctx.tx.moreSubs(left), { x: 20, y: 70 + rows * 90, w: 280, h: 50 });
  page.bottom = 70 + rows * 90 + (left ? 70 : 0);
  return page;
}

// ---------- the file ----------
function furniture(ctx, page, title) {
  if (page.architecture) return;
  const tx = ctx.tx;
  page.add({ id: "m-title", parent: "1", x: 20, y: 10, w: 1200, h: 40, label: cut(title), style: ctx.st.title, attrs: null });
  if (page.empty) page.add({ id: "m-note-0", parent: "1", x: 20, y: 70, w: 700, h: 30, label: cut(tx.empty), style: ctx.st.note, attrs: null });
  if (page.skipLegend) return;
  const top = snap((page.bottom ?? 70) + 40);
  const lines = [tx.fonts];
  if (ctx.badgesDrawnOnPage) { lines.push(tx.severity); lines.push(tx.severityNote); }
  const lg = page.add({ id: "m-legend", parent: "1", x: 20, y: top, w: 520, h: 30 + lines.length * 20 + 10, label: tx.legend, style: ctx.st.legend, attrs: null });
  lines.forEach((l, i) => page.add({ id: `m-legend-${i}`, parent: lg.id, x: 10, y: 30 + i * 20, w: 500, h: 20, label: cut(l), style: ctx.st.legendText, attrs: null }));
}

function wrap(text, width = MAX_LABEL) {
  const out = [];
  let line = "";
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    if ([...word].length > width) { if (line) out.push(line); out.push(cut(word, width)); line = ""; continue; }
    if (!line) line = word;
    else if ([...line].length + 1 + [...word].length <= width) line += ` ${word}`;
    else { out.push(line); line = word; }
  }
  if (line) out.push(line);
  return out;
}

function limitsPage(ctx, notCovered) {
  const page = new Page(`${ctx.tx.limitsPage}`);
  page.skipLegend = true;
  const lines = [ctx.tx.limitsTitle];
  for (const s of notCovered) { const w = wrap(s); w.forEach((l, i) => lines.push(`${i === 0 ? "- " : "  "}${l}`)); }
  const max = 40;
  const shown = lines.slice(0, max);
  if (lines.length > max) shown.push(ctx.tx.fullList);
  shown.forEach((l, i) => page.add({ id: `m-note-${i}`, parent: "1", x: 20, y: 70 + i * 20, w: 760, h: 20, label: cut(l), style: ctx.st.note, attrs: null }));
  return page;
}

/**
 * Labels have html=1, so draw.io renders what the attribute holds as HTML. Every text that comes from data is therefore escaped for HTML first
 * (& < >) and only then for XML: `<img src=...>` in a resource name is shown as text and never fetched. The generator writes no tag of its own.
 */
const html = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function cellXml(c) {
  if (c.edge) {
    return `        <mxCell id="${c.id}" value="${esc(html(c.label))}" style="${c.style}" edge="1" parent="${c.parent}" source="${c.source}" target="${c.target}">\n          <mxGeometry relative="1" as="geometry" />\n        </mxCell>`;
  }
  const geo = `<mxGeometry x="${snap(c.x)}" y="${snap(c.y)}" width="${snap(c.w)}" height="${snap(c.h)}" as="geometry" />`;
  if (c.attrs && Object.keys(c.attrs).length) {
    const attrs = Object.entries(c.attrs).map(([k, v]) => ` ${k}="${esc(k === "tooltip" ? html(v) : v)}"`).join("");
    return `        <UserObject id="${c.id}" label="${esc(html(c.label))}"${attrs}>\n          <mxCell style="${c.style}" vertex="1" parent="${c.parent}">\n            ${geo}\n          </mxCell>\n        </UserObject>`;
  }
  return `        <mxCell id="${c.id}" value="${esc(html(c.label))}" style="${c.style}" vertex="1" parent="${c.parent}">\n          ${geo}\n        </mxCell>`;
}

export function untouched(text) {
  const m = new RegExp(`^<mxfile host="${GEN_HOST}" ${HASH_ATTR}="([0-9a-f]{16})">\\n`).exec(text);
  return Boolean(m) && sha(text.slice(m[0].length)).slice(0, 16) === m[1];
}

/**
 * @param {object} topology a topology (see references/topology-format.md)
 * @param {{lang?: "en"|"pt-BR", severity?: boolean, severityReason?: string, armIds?: boolean, theme?: object}} opts
 *   severity: draw severity badges (the caller has validated the severity source); armIds: put ARM ids in tooltips
 * @returns {{xml: string, pages: {name: string, nodes: number, edges: number}[], notes: string[]}}
 */
export function buildDiagram(topology, opts = {}) {
  const problems = validateTopology(topology);
  if (problems.length) throw new Error(`the topology is invalid:\n${problems.map((m) => `  - ${m}`).join("\n")}`);
  const tokens = opts.theme ?? (topology.source?.kind === "azure-waf-review" ? PAPER : THEME);
  const tp = themeProblems(tokens);
  if (tp.length) throw new Error(`the theme is refused:\n${tp.map((m) => `  - ${m}`).join("\n")}`);
  if (opts.lang && !TEXT[opts.lang]) throw new Error(`unknown language ${opts.lang}`);
  // severity: true (the caller validated the source) or { counts, note }: badges the counts do not support are dropped and reported
  let dropped = 0;
  if (opts.severity && typeof opts.severity === "object") {
    const counts = opts.severity.counts ?? {};
    topology = { ...topology, nodes: topology.nodes.map((n) => {
      if (!n.badges) return n;
      const keep = n.badges.filter((b) => b.kind !== "severity" || (counts[b.severity] > 0 && b.count <= counts[b.severity]));
      dropped += n.badges.length - keep.length;
      return { ...n, badges: keep };
    }) };
  }
  const ctx = new Ctx(topology, { lang: "en", severity: false, armIds: false, ...opts }, tokens);
  const pages = [];
  const hasSevBadges = topology.nodes.some((n) => (n.badges ?? []).some((b) => b.kind === "severity" && b.count > 0));
  const levels = [...topology.levels].sort((a, b) => cmp(a.id, b.id));
  for (const level of levels) {
    ctx.badgesDrawn = false;
    if (tokens === PAPER && level.id === "L0" && level.type === "tree") {
      const subs = topology.nodes.filter((n) => n.kind === "subscription").sort((a, b) =>
        ctx.P.kids.get(b.id).length - ctx.P.kids.get(a.id).length || byLabel(a, b));
      const groups = topology.nodes.filter((n) => n.kind === "resourceGroup");
      const managers = topology.nodes.filter((n) => n.kind === "managementGroup");
      // Keep the general tree for larger estates and deeper management hierarchies.
      if (subs.length && subs.length + groups.length <= NODE_CAP && managers.length <= 1 &&
          (!managers.length || subs.every((n) => n.parent === managers[0].id))) {
        const page = new Page(`L0 · ${cut(level.title, 40)}`);
        architectureLayout(ctx, page, { cut, nodeCell, edgeCells, moreCell }).overview(subs);
        pages.push({ page, title: topology.title, sev: ctx.badgesDrawn });
        continue;
      }
    }
    if (level.type === "tree") { pages.push({ page: treePage(ctx, level), title: topology.title, sev: ctx.badgesDrawn }); continue; }
    if (level.per) {
      const pers = topology.nodes.filter((n) => n.kind === level.per &&
        !(tokens === PAPER && pages.some((p) => p.page.architecture) && n.badges?.some((b) => b.kind === "info") && !ctx.P.kids.get(n.id).length));
      const sized = pers.map((n) => ({ n, count: ctx.P.descendants(n.id).filter((d) => d.kind !== level.groupKind).length })).sort((a, b) => b.count - a.count || byLabel(a.n, b.n));
      const max = level.maxPages ?? MAX_PAGES_DEFAULT;
      const first = sized.slice(0, max);
      if (!first.length) { const pg = new Page(`${level.id} · ${cut(level.title, 40)}`); pg.empty = true; pg.bottom = 70; pages.push({ page: pg, title: topology.title, sev: false }); continue; }
      for (const { n } of first) { ctx.badgesDrawn = false; const pg = containersPage(ctx, level, n, `${level.id} · ${cut(n.label, 40)}`); pages.push({ page: pg, title: topology.title, sev: ctx.badgesDrawn }); }
      const rest = sized.slice(max);
      if (rest.length) { ctx.badgesDrawn = false; const pg = subscriptionsOverflowPage(ctx, level, rest); pages.push({ page: pg, title: topology.title, sev: ctx.badgesDrawn }); }
      continue;
    }
    pages.push({ page: containersPage(ctx, level, null, `${level.id} · ${cut(level.title, 40)}`), title: topology.title, sev: ctx.badgesDrawn });
  }
  for (const p of pages) { ctx.badgesDrawnOnPage = p.sev; furniture(ctx, p.page, p.title); }
  if (topology.notCovered?.length) pages.push({ page: limitsPage(ctx, topology.notCovered), title: topology.title, sev: false });
  if (hasSevBadges && !ctx.opts.severity) ctx.notes.push(`severity badges omitted${opts.severityReason ? `: ${opts.severityReason}` : ": no validated severity source was given"}`);
  else if (hasSevBadges) ctx.notes.push(opts.severity?.note ?? "severity badges drawn (the caller validated the severity source)");
  if (dropped) ctx.notes.push(`${dropped} severity badge(s) of the topology do not match the summary and were not drawn`);
  const t = tokens;
  const diagrams = pages.map(({ page }, i) => {
    const body = page.cells.map(cellXml).join("\n");
    return `  <diagram id="p${i + 1}-${h10(page.name)}" name="${esc(html(page.name))}">
    <mxGraphModel dx="1600" dy="1000" grid="1" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="0" pageScale="1" math="0" shadow="0" background="${t.background}" adaptiveColors="none">
      <root>
        <mxCell id="0" />
        <mxCell id="1" parent="0" />
${body}
      </root>
    </mxGraphModel>
  </diagram>`;
  });
  const body = `${diagrams.join("\n")}\n</mxfile>\n`;
  const xml = `<mxfile host="${GEN_HOST}" ${HASH_ATTR}="${sha(body).slice(0, 16)}">\n${body}`;
  return { xml, pages: pages.map(({ page }) => ({ name: page.name, nodes: page.nodes, edges: page.edges })), notes: ctx.notes };
}
void BADGE_COLORS;
