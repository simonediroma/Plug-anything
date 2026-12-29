// Validation of the topology JSON that `build` reads. The topology is DATA produced by code from collected data; the model may set the
// title and choose levels, and never writes coordinates, so any field that could carry geometry is an unknown field and is refused.
export const SCHEMA_VERSION = 1;
export const MAX_LABEL = 60;
export const LEVEL_IDS = ["L0", "L1", "L2", "L3"];
export const LEVEL_TYPES = ["tree", "containers"];
export const SEVERITIES = ["Critical", "High", "Medium", "Low", "Info"];
export const MAX_NODES = 20000;
export const MAX_EDGES = 50000;
const TOP = new Set(["schemaVersion", "title", "nodes", "edges", "levels", "notCovered", "source"]);
const NODE = new Set(["id", "kind", "label", "parent", "badges", "attributes"]);
const EDGE = new Set(["from", "to", "kind", "label"]);
const LEVEL = new Set(["id", "title", "type", "kinds", "per", "groupKind", "groupAttr", "maxPages"]);
const BADGE = new Set(["kind", "severity", "count", "text"]);
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u0080-\u009f]/;
const str = (v, max = 200) => typeof v === "string" && v.trim() !== "" && v.length <= max && !CONTROL.test(v) && !/[\r\n]/.test(v);

/** @returns {string[]} the problems of a topology, each naming the node, edge or level; empty when it can be built */
export function validateTopology(t) {
  const p = [];
  if (!t || typeof t !== "object" || Array.isArray(t)) return ["the topology must be a JSON object"];
  for (const k of Object.keys(t)) if (!TOP.has(k)) p.push(`unknown field "${k}" (the generator owns the layout: no coordinates, sizes or styles are accepted)`);
  if (t.schemaVersion !== SCHEMA_VERSION) p.push(`schemaVersion must be ${SCHEMA_VERSION}`);
  if (!str(t.title)) p.push("title must be a one-line text of at most 200 characters");
  if (!Array.isArray(t.nodes) || !t.nodes.length) return [...p, "nodes must be a non-empty list"];
  if (t.nodes.length > MAX_NODES) p.push(`more than ${MAX_NODES} nodes (${t.nodes.length}): collapse the topology first`);
  const edges = t.edges ?? [];
  if (!Array.isArray(edges)) p.push("edges must be a list");
  else if (edges.length > MAX_EDGES) p.push(`more than ${MAX_EDGES} edges`);
  const ids = new Set();
  for (const n of t.nodes) {
    const at = `node ${JSON.stringify(n?.id)}`;
    if (!n || typeof n !== "object") { p.push(`${at}: not an object`); continue; }
    for (const k of Object.keys(n)) if (!NODE.has(k)) p.push(`${at}: unknown field "${k}"`);
    if (!str(n.id, 200)) p.push(`${at}: id must be a non-empty one-line text`);
    else if (ids.has(n.id)) p.push(`duplicate id ${JSON.stringify(n.id)}`);
    else ids.add(n.id);
    if (!str(n.kind, 120)) p.push(`${at}: kind must be a non-empty one-line text`);
    if (!str(n.label)) p.push(`${at}: label must be a non-empty one-line text of at most 200 characters`);
    if (n.parent !== null && n.parent !== undefined && !str(n.parent, 200)) p.push(`${at}: parent must be null or a node id`);
    if (n.badges !== undefined) {
      if (!Array.isArray(n.badges)) p.push(`${at}: badges must be a list`);
      else for (const b of n.badges) {
        for (const k of Object.keys(b ?? {})) if (!BADGE.has(k)) p.push(`${at}: unknown badge field "${k}"`);
        if (b?.kind === "severity") {
          if (!SEVERITIES.includes(b.severity)) p.push(`${at}: a severity badge needs severity ${SEVERITIES.join(", ")}`);
          if (!Number.isInteger(b.count) || b.count < 0 || b.count > 1e6) p.push(`${at}: a severity badge needs an integer count`);
        } else if (b?.kind === "info") {
          if (!str(b.text, 30)) p.push(`${at}: an info badge needs a text of at most 30 characters`);
        } else p.push(`${at}: badge kind must be severity or info`);
      }
    }
    if (n.attributes !== undefined) {
      if (!n.attributes || typeof n.attributes !== "object" || Array.isArray(n.attributes)) p.push(`${at}: attributes must be an object of texts`);
      else for (const [k, v] of Object.entries(n.attributes)) {
        if (!/^[A-Za-z][A-Za-z0-9]{0,31}$/.test(k)) p.push(`${at}: attribute name ${JSON.stringify(k)} is not a short plain name`);
        if (typeof v !== "string" || v.length > 400 || CONTROL.test(v) || /[\r\n]/.test(v)) p.push(`${at}: attribute ${k} must be a one-line text of at most 400 characters`);
      }
    }
  }
  const byId = new Map(t.nodes.filter((n) => n && ids.has(n.id)).map((n) => [n.id, n]));
  for (const n of byId.values()) {
    if (n.parent === null || n.parent === undefined) continue;
    if (!byId.has(n.parent)) p.push(`node ${JSON.stringify(n.id)}: parent ${JSON.stringify(n.parent)} does not exist`);
  }
  for (const n of byId.values()) {
    const seen = new Set([n.id]);
    let c = n;
    while (c.parent !== null && c.parent !== undefined && byId.has(c.parent)) {
      c = byId.get(c.parent);
      if (seen.has(c.id)) { p.push(`node ${JSON.stringify(n.id)}: the parent chain is a cycle (parent loop through ${JSON.stringify(c.id)})`); break; }
      seen.add(c.id);
    }
  }
  if (Array.isArray(edges)) edges.forEach((e, i) => {
    const at = `edge #${i + 1} ${JSON.stringify(e?.from)} -> ${JSON.stringify(e?.to)}`;
    if (!e || typeof e !== "object") { p.push(`${at}: not an object`); return; }
    for (const k of Object.keys(e)) if (!EDGE.has(k)) p.push(`${at}: unknown field "${k}"`);
    if (!byId.has(e.from)) p.push(`${at}: node ${JSON.stringify(e.from)} does not exist`);
    if (!byId.has(e.to)) p.push(`${at}: node ${JSON.stringify(e.to)} does not exist`);
    if (!str(e.kind, 60)) p.push(`${at}: edge kind must be a non-empty one-line text`);
    if (e.label !== undefined && !str(e.label, 200)) p.push(`${at}: label must be a one-line text`);
  });
  const lv = t.levels;
  if (!Array.isArray(lv) || !lv.length) p.push("levels must be a non-empty list");
  else {
    const seen = new Set();
    for (const l of lv) {
      const at = `level ${JSON.stringify(l?.id)}`;
      for (const k of Object.keys(l ?? {})) if (!LEVEL.has(k)) p.push(`${at}: unknown field "${k}"`);
      if (!LEVEL_IDS.includes(l?.id)) p.push(`${at}: id must be one of ${LEVEL_IDS.join(", ")}`);
      else if (seen.has(l.id)) p.push(`${at}: appears twice`);
      else seen.add(l.id);
      if (!str(l?.title, 80)) p.push(`${at}: title must be a short one-line text`);
      if (!LEVEL_TYPES.includes(l?.type)) p.push(`${at}: level type must be one of ${LEVEL_TYPES.join(", ")}`);
      if (l?.kinds !== undefined && (!Array.isArray(l.kinds) || l.kinds.some((k) => !str(k, 120)))) p.push(`${at}: kinds must be a list of kinds`);
      for (const k of ["per", "groupKind", "groupAttr"]) if (l?.[k] !== undefined && !str(l[k], 120)) p.push(`${at}: ${k} must be a text`);
      if (l?.maxPages !== undefined && !(Number.isInteger(l.maxPages) && l.maxPages >= 1 && l.maxPages <= 50)) p.push(`${at}: maxPages must be an integer from 1 to 50`);
      if (l?.type === "tree" && (l.per || l.groupKind || l.groupAttr)) p.push(`${at}: a tree level takes only kinds`);
    }
  }
  if (t.notCovered !== undefined && (!Array.isArray(t.notCovered) || t.notCovered.some((s) => typeof s !== "string" || CONTROL.test(s)))) p.push("notCovered must be a list of texts");
  if (t.source !== undefined && (typeof t.source !== "object" || t.source === null || Array.isArray(t.source))) p.push("source must be an object");
  return p;
}
