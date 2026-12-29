// `waf.mjs topology`: the sealed collected data becomes a topology (nodes, edges, levels) for the architecture-diagram skill.
// Only data that is already in collected/ is used (redacted and sealed by collect), plus run.json (counts and, in the default mode, the
// subscription ids the run was planned with). Nothing is read from the tenant and nothing from the alias file. The model never writes it.
//
// What the collected data is: offenders. A resource appears only when at least one check flagged it, so without an inventory this is a map
// of the findings over the tenant; the topology says so (notCovered). When the manifest seals an inventory (invtopo.mjs) the counts, the
// network resources and their relations are real, and every cut made to fit a page is declared. Resources are folded by ARM id (an Advisor or Resource Health
// line belongs to its parent resource), subscription-scope findings (role assignments, Defender, policy) are counted on the
// subscription, and the number of resource nodes is capped so a whole tenant stays a bounded file.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ENGINE_VERSION } from "./collect.mjs";
import { REASON_NAMES, TXT } from "./i18n.mjs";
import { EDGE_BUDGET, KIND, PAGE_BUDGET, EDGE_PRIORITY, inventoryOverlay, readInventory, readPart } from "./invtopo.mjs";
import { effectiveStates, readAnswers, readManifest } from "./reports.mjs";
import { UsageError, sha256 } from "./util.mjs";

export const MAX_RESOURCE_NODES = 2000;
export const LEVEL_NAMES = ["L0", "L1", "L2"];
const NETWORK_KINDS = ["microsoft.network/virtualnetworks", "microsoft.network/virtualnetworks/subnets", "microsoft.network/networksecuritygroups", "microsoft.network/azurefirewalls", "microsoft.network/publicipaddresses", "microsoft.network/privateendpoints", "microsoft.network/privatednszones", "microsoft.network/virtualnetworkgateways", "microsoft.network/routetables", "microsoft.network/loadbalancers", "microsoft.network/applicationgateways", "microsoft.network/networkinterfaces"];
const SEVERITIES = ["Critical", "High", "Medium", "Low", "Info"];
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GUID_IN_TEXT = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
/** A GUID inside a longer name (`DefaultWorkspace-<guid>-CCAN`, `nic.<guid>`) becomes `…` plus its last four characters, like a name that is a GUID; the diagram refuses any label that still holds one. */
export const shortenGuids = (s, strict = false) => String(s).replace(GUID_IN_TEXT, (g) => strict ? "…" : `…${g.slice(-4)}`);
/**
 * A tenant name is drawn only when it is a short ARM-style name (1 to 32 characters of [A-Za-z0-9._()-], at most 3 of . - _); anything else becomes the type plus
 * four characters of a hash. A short name is still text the tenant wrote: the defense that remains is that the agent reads every label as data, never as an instruction.
 */
export const isPlain = (raw) => typeof raw === "string" && /^[A-Za-z0-9._()-]{1,32}$/.test(raw) && (raw.match(/[._-]/g) ?? []).length <= 3;
const hash4 = (key) => createHash("sha256").update(key).digest("hex").slice(0, 4);
const plain = (raw, short, key) => (isPlain(raw) ? raw : `${short} …${hash4(key)}`);
/** The ARM id of a node attribute: each segment that is not a plain name (a GUID stays) is replaced by ~hash. */
const safeArm = (id) => id.split("/").map((seg) => (seg === "" || isPlain(seg) || GUID.test(seg) ? seg : `~${hash4(seg)}`)).join("/");
const h8 = (s) => createHash("sha256").update(s).digest("hex").slice(0, 8);
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export const MAX_LABEL = 60;
const BUILTIN_ROLES = {
  "8e3af657-a8ff-443c-a75c-2fe8c4bcb635": "Owner",
  "b24988ac-6180-42a0-ab88-20f7382dd24c": "Contributor",
  "acdd72a7-3385-48ef-bd42-f606fba81ae7": "Reader",
  "18d7d88d-d35e-4fb5-a5c3-7773c20a72d9": "User Access Administrator",
};

/** One ARM id, split. `scope`: "subscription" (the id is the subscription), "subscription-scope" (a resource at subscription level), "resource". */
export function parseArmId(id) {
  const m = /^\/subscriptions\/([^/]+)(\/.*)?$/i.exec(String(id ?? ""));
  if (!m) return null;
  const sub = m[1];
  const rest = m[2] ?? "";
  if (!rest || rest === "/") return { scope: "subscription", sub };
  const rg = /^\/resourceGroups\/([^/]+)(\/.*)?$/i.exec(rest);
  const prov = (tail) => {
    const parts = tail.split(/\/providers\//i).filter(Boolean);
    const first = parts[0]?.split("/").filter(Boolean) ?? [];
    if (first.length < 3) return null;
    const ns = first[0];
    const segs = first.slice(1);
    const types = segs.filter((_, i) => i % 2 === 0);
    const names = segs.filter((_, i) => i % 2 === 1);
    return { path: `/providers/${parts[0]}`, kind: `${ns}/${types.join("/")}`.toLowerCase(), name: names.at(-1) ?? segs.at(-1), nested: parts.length > 1 };
  };
  if (!rg) { const p = /^\/providers\/(.+)$/i.exec(rest); const r = p ? prov(p[1]) : null; return r ? { scope: "subscription-scope", sub, kind: r.kind } : { scope: "other", sub }; }
  const rgName = rg[1];
  const p = rg[2] ? /^\/providers\/(.+)$/i.exec(rg[2]) : null;
  const r = p ? prov(p[1]) : null;
  if (!r) return { scope: "group", sub, rg: rgName };
  return { scope: "resource", sub, rg: rgName, kind: r.kind, name: r.name, key: `/subscriptions/${sub}/resourceGroups/${rgName}${r.path}`.toLowerCase(), armId: `/subscriptions/${sub}/resourceGroups/${rgName}${r.path}` };
}

/** The severity of each node from severity-summary.json, only when it is valid (the hash of assessment.json) and the run id agrees. */
export function severityByKey({ runDir, manifest, run }) {
  const apath = join(runDir, "assessment.json");
  const spath = join(runDir, "severity-summary.json");
  if (!existsSync(apath)) return { used: false, reason: "assessment.json does not exist yet" };
  if (!existsSync(spath)) return { used: false, reason: "severity-summary.json does not exist: cap-check has not passed" };
  let buf, a, sum;
  try { buf = readFileSync(apath); a = JSON.parse(buf.toString("utf8")); sum = JSON.parse(readFileSync(spath, "utf8")); } catch { return { used: false, reason: "assessment.json or severity-summary.json cannot be read" }; }
  if (sum?.assessmentSha256 !== sha256(buf)) return { used: false, reason: "severity-summary.json is stale: its hash differs from assessment.json" };
  if (sum?.runId !== run.runId) return { used: false, reason: "severity-summary.json is for another run" };
  const findingsOf = Array.isArray(a.findings) ? a.findings : [];
  const recount = Object.fromEntries(SEVERITIES.map((k) => [k, findingsOf.filter((f) => f?.severity === k).length]));
  if (SEVERITIES.some((k) => sum.counts?.[k] !== recount[k])) return { used: false, reason: "severity-summary.json counts differ from the severities in assessment.json" };
  const listed = new Map((sum.findings ?? []).map((f) => [f.id, f.severity]));
  if (listed.size !== findingsOf.length || findingsOf.some((f) => listed.get(f?.id) !== f?.severity)) return { used: false, reason: "the findings listed by severity-summary.json differ from the severities in assessment.json (counts are checked too)" };
  const sevOf = listed;
  const partsOf = (name) => Object.values(manifest.checks ?? {}).some((c) => (c.parts ?? []).some((p) => p.name === name));
  const evidence = new Map((a.evidence ?? []).map((e) => [e.id, e]));
  const perFinding = [];
  for (const f of a.findings ?? []) {
    const sev = sevOf.get(f.id);
    if (!SEVERITIES.includes(sev)) continue;
    const keys = new Set();
    for (const eid of f.evidence ?? []) {
      const e = evidence.get(eid);
      if (e?.kind !== "file" || !/^[A-Z]{2}-[A-Z]+-\d{3}\.\d{3}\.jsonl$/.test(e.path ?? "") || !partsOf(e.path)) continue;
      let lines;
      try { lines = readPart(runDir, e.path); } catch { continue; }
      for (let n = e.startLine; Number.isInteger(n) && n <= e.endLine && n <= lines.length; n++) keys.add(lines[n - 1].id);
    }
    perFinding.push({ severity: sev, ids: [...keys] });
  }
  return { used: true, perFinding };
}

export const TOPO_MODES = ["findings", "dependencies", "iam"];
export const TOPO_FILES = {
  findings: "topology.json",
  dependencies: "topology-dependencies.json",
  iam: "topology-iam.json",
};

function dedupEdges(rawEdges, nodeIds) {
  const seen = new Set();
  const out = [];
  for (const e of rawEdges) {
    if (!e || e.from === e.to || !nodeIds.has(e.from) || !nodeIds.has(e.to)) continue;
    const k = `${e.from}|${e.to}|${e.kind}|${e.label ?? ""}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(e);
  }
  return out.sort((a, b) => cmp(a.from, b.from) || cmp(a.to, b.to) || cmp(a.kind, b.kind) || cmp(a.label ?? "", b.label ?? ""));
}

function addScopeHierarchy({ nodes, subs, groups, scope, strict, T, fit, badgesFor, subRes, emptyNote = null, subTotals = null, noTotals = false }) {
  const mgRaw = scope.managementGroup;
  let top = "tenant";
  if (mgRaw) {
    nodes.push({ id: "mg", kind: "managementGroup", label: !strict && !GUID.test(mgRaw) ? String(mgRaw).slice(0, 60) : T.mg, parent: "tenant" });
    top = "mg";
  }
  const subLabel = (s) => (strict ? s.seg : isPlain(s.name) ? s.name : T.sub(s.seg.slice(-4)));
  const getSub = (seg) => { const k = seg.toLowerCase(); if (!subs.has(k)) subs.set(k, { seg, name: null, checks: new Set(), scoped: new Set() }); return subs.get(k); };
  if (!strict) {
    for (const id of scope.subscriptions ?? []) getSub(id);
    for (const n of scope.notCovered ?? []) if (GUID.test(n.id ?? "")) getSub(n.id);
  }
  const notReadIds = new Set((scope.notCovered ?? []).map((n) => String(n.id).toLowerCase()));
  let notReadDrawn = 0;
  for (const [k, s] of [...subs].sort(([x], [y]) => cmp(x, y))) {
    const id = `sub:${h8(k)}`;
    const note = notReadIds.has(k) ? null : emptyNote?.(k);
    const n = { id, kind: "subscription", label: note ? `${[...shortenGuids(subLabel(s), strict)].slice(0, MAX_LABEL - [...note].length - 3).join("")} · ${note}` : fit(subLabel(s)), parent: top, attributes: {} };
    if (!strict && notReadIds.has(k)) { n.badges = [{ kind: "info", text: T.notRead }]; notReadDrawn++; }
    if (s.scoped.size) n.attributes.subscriptionScope = String(s.scoped.size);
    n.attributes.checks = [...s.checks].sort().join(",");
    if (!n.attributes.checks) delete n.attributes.checks;
    // real total when the inventory has one; the nodes drawn only without an inventory; with one that has no total, nothing (a count of nodes is not a count of resources)
    if (subRes && !noTotals) n.attributes.resources = String(subTotals ? (subTotals.get(k) ?? 0) : (subRes.get(k) ?? 0));
    const b = badgesFor(id);
    if (b.length) n.badges = [...(n.badges ?? []), ...b];
    nodes.push(n);
  }
  if (strict) {
    const seen = subs.size;
    const readable = Number.isInteger(scope.visible) ? Math.max(0, scope.visible - seen) : 0;
    const unread = (scope.notCovered ?? []).length;
    if (readable) nodes.push({ id: "sub:other", kind: "subscription", label: fit(`${T.otherSubs(readable)}${emptyNote ? ` · ${emptyNote("")}` : ""}`), parent: top, attributes: { aggregate: "true" } });
    if (unread) { nodes.push({ id: "sub:unread", kind: "subscription", label: T.unread(unread), parent: top, badges: [{ kind: "info", text: T.notRead }], attributes: { aggregate: "true" } }); notReadDrawn += unread; }
  }
  return { top, notReadDrawn };
}

function buildIamTopology({ runDir, run, catalog, manifest, states, lang, title, levels, T, fit }) {
  const strict = run.redact === "strict";
  const subs = new Map();
  const groups = new Map();
  const identities = new Map(); // lower principalId -> { id, raw, kind, checks:Set, groupCount, daysSinceLastSignIn }
  const rowIdToPrincipal = new Map();
  const getSub = (seg) => { const k = seg.toLowerCase(); if (!subs.has(k)) subs.set(k, { seg, name: null, checks: new Set(), scoped: new Set() }); return subs.get(k); };
  const scope = run.scope ?? {};
  const mgRaw = scope.managementGroup;
  const rawEdges = [];
  let unparsed = 0;

  for (const [checkId, e] of Object.entries(manifest.checks ?? {}).sort(([x], [y]) => cmp(x, y))) {
    if (!checkId.startsWith("SE-IAM-")) continue;
    for (const part of e.parts ?? []) {
      for (const row of readPart(runDir, part.name)) {
        const pId = parseArmId(row.id);
        const pScope = typeof row.scope === "string" ? parseArmId(row.scope) : null;
        const rawSub = pScope?.sub ?? pId?.sub ?? (typeof row.subscriptionId === "string" && row.subscriptionId ? row.subscriptionId : null);
        const subSeg = rawSub && strict && GUID.test(rawSub) ? `sub-${h8(rawSub.toLowerCase())}` : rawSub;
        if (subSeg) getSub(subSeg).checks.add(checkId);
        else if (!pId && !pScope) unparsed++;

        if (typeof row.principalId !== "string" || !row.principalId) continue;
        const pk = row.principalId.toLowerCase();
        const idNode = `id:${h8(pk)}`;
        const pt = String(row.principalType ?? "").toLowerCase();
        const kind = pt === "user" || checkId === "SE-IAM-006" ? "identity:user" : pt === "group" ? "identity:group" : pt === "serviceprincipal" ? "identity:serviceprincipal" : "identity:other";
        if (!identities.has(pk)) identities.set(pk, { id: idNode, raw: row.principalId, kind, checks: new Set(), groupCount: null, daysSinceLastSignIn: null });
        const idObj = identities.get(pk);
        if (idObj.kind === "identity:other" && kind !== "identity:other") idObj.kind = kind;
        idObj.checks.add(checkId);
        if (Number.isFinite(row.groupCount)) idObj.groupCount = row.groupCount;
        if (Number.isFinite(row.daysSinceLastSignIn)) idObj.daysSinceLastSignIn = row.daysSinceLastSignIn;
        if (typeof row.id === "string") rowIdToPrincipal.set(row.id, idNode);

        let targetId = null;
        if (typeof row.scope === "string" && /^\/providers\/Microsoft\.Management\/managementGroups\//i.test(row.scope)) {
          targetId = mgRaw ? "mg" : "tenant";
        } else {
          const sp = pScope ?? pId;
          if (sp?.sub) {
            getSub(sp.sub);
            if ((sp.scope === "group" || sp.scope === "resource") && sp.rg) {
              const gk = `${sp.sub.toLowerCase()}|${sp.rg.toLowerCase()}`;
              if (!groups.has(gk)) groups.set(gk, { sub: sp.sub, rg: sp.rg });
              targetId = `rg:${h8(gk)}`;
            } else {
              targetId = `sub:${h8(sp.sub.toLowerCase())}`;
            }
          }
        }
        if (targetId) {
          // a built-in role by its id, else the name when it is plain, else the id's last four characters: a custom role name is text the tenant wrote
          let roleLabel = checkId;
          const tail = typeof row.roleDefinitionId === "string" ? (row.roleDefinitionId.split("/").at(-1) ?? "").toLowerCase() : "";
          if (BUILTIN_ROLES[tail]) roleLabel = BUILTIN_ROLES[tail];
          else if (isPlain(row.roleName)) roleLabel = row.roleName;
          else if (!strict && GUID.test(tail)) roleLabel = `role:${tail.slice(-4)}`;
          else if (tail) roleLabel = `role:${hash4(tail)}`;
          rawEdges.push({ from: idNode, to: targetId, kind: "rbac", label: fit(roleLabel) });
        }
      }
    }
  }

  const sev = severityByKey({ runDir, manifest, run });
  const countsByNode = new Map();
  if (sev.used) for (const f of sev.perFinding) {
    const touched = new Set();
    for (const rid of f.ids) {
      if (rowIdToPrincipal.has(rid)) touched.add(rowIdToPrincipal.get(rid));
      const p = parseArmId(rid);
      if (!p) continue;
      if ((p.scope === "group" || p.scope === "resource") && p.rg) touched.add(`rg:${h8(`${p.sub.toLowerCase()}|${p.rg.toLowerCase()}`)}`);
      touched.add(`sub:${h8(p.sub.toLowerCase())}`);
    }
    for (const n of touched) { const c = countsByNode.get(n) ?? {}; c[f.severity] = (c[f.severity] ?? 0) + 1; countsByNode.set(n, c); }
  }
  const badgesFor = (id) => SEVERITIES.filter((k) => countsByNode.get(id)?.[k]).map((k) => ({ kind: "severity", severity: k, count: countsByNode.get(id)[k] }));

  const nodes = [{ id: "tenant", kind: "tenant", label: T.tenant, parent: null }];
  const { top, notReadDrawn } = addScopeHierarchy({ nodes, subs, groups, scope, strict, T, fit, badgesFor, subRes: null });
  for (const [gk, g] of [...groups].sort(([x], [y]) => cmp(x, y))) {
    const id = `rg:${h8(gk)}`;
    const n = { id, kind: "resourceGroup", label: fit(plain(g.rg, "rg", gk)), parent: `sub:${h8(g.sub.toLowerCase())}` };
    const b = badgesFor(id);
    if (b.length) n.badges = b;
    nodes.push(n);
  }
  const keptIdentities = [...identities.entries()].sort(([x], [y]) => cmp(x, y)).slice(0, MAX_RESOURCE_NODES);
  for (const [, idObj] of keptIdentities) {
    const tag = strict ? h8(idObj.raw.toLowerCase()) : GUID.test(idObj.raw) ? `…${idObj.raw.slice(-4)}` : plain(idObj.raw, "id", idObj.raw.toLowerCase());
    const attributes = { checks: [...idObj.checks].sort().join(",") };
    if (idObj.groupCount !== null) attributes.groupCount = String(idObj.groupCount);
    if (idObj.daysSinceLastSignIn !== null) attributes.daysSinceLastSignIn = String(idObj.daysSinceLastSignIn);
    const n = { id: idObj.id, kind: idObj.kind, label: fit(T.identity(idObj.kind, tag)), parent: top, attributes };
    const b = badgesFor(idObj.id);
    if (b.length) n.badges = b;
    nodes.push(n);
  }

  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges = dedupEdges(rawEdges, nodeIds);
  const nv = [...states].filter(([, v]) => v.state === "not-verified" || v.state === "needs-questionnaire").map(([id, v]) => ({ check: id, reason: v.state === "needs-questionnaire" ? "needs-questionnaire" : v.reason })).sort((x, y) => cmp(x.check, y.check));
  const nvReasons = {};
  for (const x of nv) nvReasons[x.reason] = (nvReasons[x.reason] ?? 0) + 1;
  const NC = T.notCovered;
  const notCovered = [NC.iam];
  const unreadCount = notReadDrawn || (scope.notCovered ?? []).length;
  if (unreadCount) notCovered.push(NC.scope(unreadCount));
  if (nv.length) notCovered.push(NC.notVerified(nv.length, Object.entries(nvReasons).sort(([x], [y]) => cmp(x, y)).map(([r, n]) => `${REASON_NAMES[lang][r] ?? r}: ${n}`).join(", ")));
  if (run.fixtures !== false) notCovered.push(NC.fixtures);

  const lv = [
    { id: "L0", title: T.layers.iam, type: "tree", kinds: ["tenant", "managementGroup", "subscription", "resourceGroup", "identity:user", "identity:group", "identity:serviceprincipal", "identity:other"] },
  ].filter((l) => levels.includes(l.id));
  if (!lv.length) lv.push({ id: "L0", title: T.layers.iam, type: "tree", kinds: ["tenant", "managementGroup", "subscription", "resourceGroup", "identity:user", "identity:group", "identity:serviceprincipal", "identity:other"] });

  return {
    schemaVersion: 1,
    title: (title ?? T.titleIam(run.runId)).slice(0, 200),
    source: {
      kind: "azure-waf-review", mode: "iam", runId: run.runId, fixtures: run.fixtures !== false, redact: run.redact, engineVersion: ENGINE_VERSION, catalogSha256: catalog.sha256.slice(0, 12),
      manifestSha256: sha256(readFileSync(join(runDir, "collected", "manifest.json"))).slice(0, 16), lang,
      scope: { visible: scope.visible ?? null, expected: scope.expected ?? null, complete: scope.complete ?? null },
      notVerified: nv, unparsedLines: unparsed,
      truncated: { resourcesDrawn: keptIdentities.length, resourcesOmitted: Math.max(0, identities.size - keptIdentities.length) }, labelsCut: 0,
      severity: sev.used ? { used: true } : { used: false, reason: sev.reason },
    },
    nodes,
    edges,
    levels: lv,
    notCovered,
  };
}

/** @returns {object} the topology (schemaVersion 1) of the architecture-diagram skill, plus what it does not cover */
export function buildTopology({ runDir, run, catalog, lang = "en", title = null, levels = LEVEL_NAMES, mode = "findings" }) {
  if (!TOPO_MODES.includes(mode)) throw new Error(`unknown topology mode ${JSON.stringify(mode)}`);
  const T = TXT[lang].topo;
  let labelsCut = 0;
  // the diagram refuses a label of more than 60 characters, so the topology cuts it the same way and says how many it cut
  const fit = (label) => { const a = [...shortenGuids(label, strict)]; if (a.length <= MAX_LABEL) return a.join(""); labelsCut++; return `${a.slice(0, MAX_LABEL - 1).join("")}…`; };
  const manifest = readManifest(runDir);
  const strict = run.redact === "strict";
  const a = readAnswers(runDir, catalog);
  const states = effectiveStates({ catalog, manifest, answers: a.answers ?? null, pillars: run.pillars });
  if (mode === "iam") return buildIamTopology({ runDir, run, catalog, manifest, states, lang, title, levels, T, fit });

  // 1. the lines, folded by resource
  const subs = new Map(); // lower sub segment -> { seg, name, checks:Set, scoped:Set }
  const groups = new Map(); // lower sub|rg -> { sub, rg }
  const res = new Map(); // key -> { kind, name, armId, sub, rg, checks:Set }
  const getSub = (seg) => { const k = seg.toLowerCase(); if (!subs.has(k)) subs.set(k, { seg, name: null, checks: new Set(), scoped: new Set() }); return subs.get(k); };
  /** The resource group and the resource of a parsed ARM id, created once (key: the lower-cased id). */
  const addRes = (p) => {
    const gk = `${p.sub.toLowerCase()}|${p.rg.toLowerCase()}`;
    if (!groups.has(gk)) groups.set(gk, { sub: p.sub, rg: p.rg });
    if (!res.has(p.key)) res.set(p.key, { kind: p.kind, name: null, tail: p.name, armId: p.armId, sub: p.sub, rg: p.rg, checks: new Set() });
    return res.get(p.key);
  };
  const resolveArmNode = (armId) => {
    const p = parseArmId(armId);
    if (!p) return null;
    getSub(p.sub);
    if (p.scope === "subscription" || p.scope === "subscription-scope" || p.scope === "other") return `sub:${h8(p.sub.toLowerCase())}`;
    const gk = `${p.sub.toLowerCase()}|${p.rg.toLowerCase()}`;
    if (!groups.has(gk)) groups.set(gk, { sub: p.sub, rg: p.rg });
    if (p.scope === "group" || (p.scope === "resource" && p.kind === "microsoft.authorization/roleassignments")) return `rg:${h8(gk)}`;
    if (p.scope === "resource") {
      addRes(p);
      return `res:${h8(p.key)}`;
    }
    return null;
  };
  const rawEdges = [];
  let unparsed = 0;
  for (const [checkId, e] of Object.entries(manifest.checks ?? {}).sort(([x], [y]) => cmp(x, y))) {
    for (const part of e.parts ?? []) {
      for (const row of readPart(runDir, part.name)) {
        const p = parseArmId(row.id);
        if (!p) { unparsed++; continue; }
        const s = getSub(p.sub);
        if (p.scope === "subscription") { s.checks.add(checkId); if (typeof row.name === "string" && row.name && !s.name) s.name = row.name; }
        else if (p.scope === "subscription-scope") { s.scoped.add(row.id.toLowerCase()); s.checks.add(checkId); }
        else if (p.scope === "resource" && p.kind === "microsoft.authorization/roleassignments") {
          const gk = `${p.sub.toLowerCase()}|${p.rg.toLowerCase()}`;
          if (!groups.has(gk)) groups.set(gk, { sub: p.sub, rg: p.rg });
          s.scoped.add(row.id.toLowerCase());
          s.checks.add(checkId);
        } else if (p.scope === "resource") {
          const r = addRes(p);
          r.checks.add(checkId);
          // the name comes from the line of the resource itself, not from an extension resource under it
          if (typeof row.name === "string" && row.name && row.id.toLowerCase() === p.armId.toLowerCase()) r.name = row.name;
        } else if (p.scope === "group") { const gk = `${p.sub.toLowerCase()}|${p.rg.toLowerCase()}`; if (!groups.has(gk)) groups.set(gk, { sub: p.sub, rg: p.rg }); s.checks.add(checkId); }
        else unparsed++;

        if (mode === "dependencies") {
          const self = resolveArmNode(row.id);
          const src = typeof row.sourceResourceId === "string" ? resolveArmNode(row.sourceResourceId) : null;
          const tgt = typeof row.targetResourceUri === "string" ? resolveArmNode(row.targetResourceUri) : typeof row.targetResourceId === "string" ? resolveArmNode(row.targetResourceId) : null;
          if (src && tgt && src !== tgt) rawEdges.push({ from: src, to: tgt, kind: "dependsOn", label: fit(checkId) });
          else {
            if (src && self && src !== self) rawEdges.push({ from: self, to: src, kind: "source", label: fit(checkId) });
            if (tgt && self && tgt !== self) rawEdges.push({ from: self, to: tgt, kind: "target", label: fit(checkId) });
          }
          const resRef = typeof row.resourceId === "string" ? resolveArmNode(row.resourceId) : null;
          if (resRef && self && resRef !== self) rawEdges.push({ from: self, to: resRef, kind: "resource", label: fit(checkId) });
          const scopeRef = typeof row.scope === "string" ? resolveArmNode(row.scope) : null;
          if (scopeRef && self && scopeRef !== self) rawEdges.push({ from: self, to: scopeRef, kind: "scope", label: fit(checkId) });
        }
      }
    }
  }

  // 2. severity (only from a valid severity-summary.json)
  const sev = severityByKey({ runDir, manifest, run });
  const countsByNode = new Map(); // node id -> { Critical: n, ... }
  const nodeOf = (id) => {
    const p = parseArmId(id);
    if (!p) return [];
    const chain = [];
    if (p.scope === "resource" && p.kind === "microsoft.authorization/roleassignments") chain.push(`rg:${h8(`${p.sub.toLowerCase()}|${p.rg.toLowerCase()}`)}`);
    else if (p.scope === "resource") chain.push(`res:${h8(p.key)}`, `rg:${h8(`${p.sub.toLowerCase()}|${p.rg.toLowerCase()}`)}`);
    else if (p.scope === "group") chain.push(`rg:${h8(`${p.sub.toLowerCase()}|${p.rg.toLowerCase()}`)}`);
    chain.push(`sub:${h8(p.sub.toLowerCase())}`);
    return chain;
  };
  if (sev.used) for (const f of sev.perFinding) {
    const touched = new Set(f.ids.flatMap(nodeOf));
    for (const n of touched) { const c = countsByNode.get(n) ?? {}; c[f.severity] = (c[f.severity] ?? 0) + 1; countsByNode.set(n, c); }
  }
  const badgesFor = (id) => SEVERITIES.filter((k) => countsByNode.get(id)?.[k]).map((k) => ({ kind: "severity", severity: k, count: countsByNode.get(id)[k] }));

  // 3. nodes
  const nodes = [{ id: "tenant", kind: "tenant", label: T.tenant, parent: null }];
  const scope = run.scope ?? {};
  const invData = readInventory({ runDir, manifest });
  const ov = invData?.usable ? inventoryOverlay({ inv: invData, mode, res, groups, subs, getSub, parseArmId, addRes, h8, T, fit, connectedIds: new Set(rawEdges.flatMap((e) => [e.from, e.to])) }) : null;
  const subRes = new Map();
  if (ov) for (const [k, n] of ov.subDrawn) subRes.set(k, n);
  else for (const r of res.values()) subRes.set(r.sub.toLowerCase(), (subRes.get(r.sub.toLowerCase()) ?? 0) + 1);
  // a subscription with nothing drawn says why: a real zero, an inventory that was not collected, or resources the view leaves out
  const emptyNote = (k) => {
    if ((subRes.get(k) ?? 0) > 0 && k !== "") return null;
    if (!ov?.subTotals) return T.invNone;
    const n = ov.subTotals.get(k) ?? 0;
    return n ? T.noDetail(n) : T.invZero;
  };
  const { notReadDrawn } = addScopeHierarchy({ nodes, subs, groups, scope, strict, T, fit, badgesFor, subRes, emptyNote, subTotals: ov?.subResources ?? null, noTotals: Boolean(ov && !ov.subResources) });

  // resource groups and resources, with the cap
  const ranked = [...res.entries()].sort(([ka, a1], [kb, b1]) => b1.checks.size - a1.checks.size || cmp(ka, kb));
  const kept = ov ? ov.kept : new Set(ranked.slice(0, MAX_RESOURCE_NODES).map(([k]) => k));
  const omittedByGroup = new Map();
  const perGroup = new Map();
  for (const [k, r] of res) {
    const gk = `${r.sub.toLowerCase()}|${r.rg.toLowerCase()}`;
    perGroup.set(gk, (perGroup.get(gk) ?? 0) + 1);
    if (!kept.has(k)) omittedByGroup.set(gk, (omittedByGroup.get(gk) ?? 0) + 1);
  }
  for (const [gk, g] of [...groups].sort(([x], [y]) => cmp(x, y))) {
    if (ov && !ov.rgKeep.has(gk)) continue;
    const id = `rg:${h8(gk)}`;
    const attributes = ov ? (ov.rgTotals.has(gk) ? { resources: String(ov.rgTotals.get(gk)) } : {}) : { resources: String(perGroup.get(gk) ?? 0) };
    if (!ov && omittedByGroup.get(gk)) attributes.omitted = String(omittedByGroup.get(gk));
    const n = { id, kind: "resourceGroup", label: fit(plain(g.rg, "rg", gk)), parent: `sub:${h8(g.sub.toLowerCase())}`, attributes };
    const b = badgesFor(id);
    if (b.length) n.badges = b;
    nodes.push(n);
  }
  for (const [k, r] of [...res].sort(([x], [y]) => cmp(x, y))) {
    if (!kept.has(k)) continue;
    const short = r.kind.split("/").at(-1);
    const raw = r.name ?? r.tail ?? short;
    const label = GUID.test(raw) && strict ? short : GUID.test(raw) ? `${short} …${raw.slice(-4)}` : plain(raw, short, k);
    const id = `res:${h8(k)}`;
    const attrs = { armId: strict ? r.armId : safeArm(r.armId), ...(ov?.extra.get(k) ?? {}) };
    if (r.checks.size) attrs.checks = [...r.checks].sort().join(",");
    else attrs.placeholder = "true";
    const n = { id, kind: KIND.test(r.kind) ? r.kind : "unknown", label: fit(label), parent: `rg:${h8(`${r.sub.toLowerCase()}|${r.rg.toLowerCase()}`)}`, attributes: attrs };
    const b = badgesFor(id);
    if (b.length) n.badges = b;
    nodes.push(n);
  }
  if (ov) nodes.push(...ov.aggs);

  const nodeIds = new Set(nodes.map((n) => n.id));
  if (nodeIds.size !== nodes.length) throw new Error("two nodes hash to the same id (8-hex-digit collision); nothing was written");
  let edges = [];
  let edgesOmitted = 0;
  if (mode === "dependencies") {
    const all = [...rawEdges, ...(ov ? ov.edges : [])];
    edges = dedupEdges(all, nodeIds);
    const prio = (k) => { const i = EDGE_PRIORITY.indexOf(k); return i < 0 ? EDGE_PRIORITY.length : i; };
    if (edges.length > EDGE_BUDGET) edges = dedupEdges(edges.sort((x, y) => prio(x.kind) - prio(y.kind)).slice(0, EDGE_BUDGET), nodeIds);
    const every = [...rawEdges, ...(ov?.allEdges ?? [])];
    edgesOmitted = Math.max(0, dedupEdges(every, new Set(every.flatMap((e) => [e.from, e.to]))).length + (ov?.stats.skippedEdges ?? 0) - edges.length);
    if (!edges.length) {
      const had = (ov?.allEdges.length ?? 0) + rawEdges.length;
      throw new UsageError(had
        ? `topology --mode dependencies found ${had} relation(s) but none fit the page budget (${PAGE_BUDGET} nodes per subscription): their resources were folded out, so no edge can be drawn. Nothing was written.`
        : invData?.usable
          ? "topology --mode dependencies has no edge to draw: the sealed inventory holds no relation between the resources it read (peering, Private Endpoint, NIC or NSG to subnet, Private DNS link) and no check line names a dependency. Use --mode findings for the landscape; nothing was written."
          : "topology --mode dependencies has no edge to draw: this run has no usable inventory (it was collected before the inventory existed, with --pillar or --check, or every inventory query failed) and no check line names a dependency. Run collect again in full with the current engine; nothing was written.");
    }
  }

  // 4. what is not covered, said in the topology itself
  const omitted = [...omittedByGroup.values()].reduce((x, y) => x + y, 0);
  const nv = [...states].filter(([, v]) => v.state === "not-verified" || v.state === "needs-questionnaire").map(([id, v]) => ({ check: id, reason: v.state === "needs-questionnaire" ? "needs-questionnaire" : v.reason })).sort((x, y) => cmp(x.check, y.check));
  const nvReasons = {};
  for (const x of nv) nvReasons[x.reason] = (nvReasons[x.reason] ?? 0) + 1;
  const NC = T.notCovered;
  const notCovered = ov ? [NC.invRead, NC.invNot] : [NC.offenders, NC.inventory, mode === "dependencies" ? NC.depsRelations : NC.relations, NC.counts];
  if (!ov) notCovered.push(invData ? NC.invFailedAll : NC.invMissing);
  if (ov) {
    const st = ov.stats;
    if (mode === "findings") notCovered.push(NC.invNoEdges);
    if (st.folded) notCovered.push(NC.invFolded(st.folded, mode));
    if (st.groupsOmitted) notCovered.push(NC.invGroups(st.groupsOmitted, st.groupResources));
    if (st.unlisted) notCovered.push(NC.invUnlisted(st.unlisted, invData.limits.maxRows));
    if (st.unconnected) notCovered.push(NC.invUnconnected(st.unconnected));
    if (edgesOmitted) notCovered.push(NC.invEdges(edges.length, edgesOmitted));
    if (invData.cut.length) notCovered.push(NC.invCut(invData.cut.join(", "), invData.limits.maxRows));
    if (invData.bad.length) notCovered.push(NC.invFailed(invData.bad.map((b) => `${b.id} (${b.reason})`).join(", ")));
    if (!invData.totals) notCovered.push(NC.invNoTotals);
  } else if (invData?.bad.length) notCovered.push(NC.invFailed(invData.bad.map((b) => `${b.id} (${b.reason})`).join(", ")));
  if (omitted && !ov) notCovered.push(NC.truncated(MAX_RESOURCE_NODES, omitted));
  const unreadCount = notReadDrawn || (scope.notCovered ?? []).length;
  if (unreadCount) notCovered.push(NC.scope(unreadCount));
  if (nv.length) notCovered.push(NC.notVerified(nv.length, Object.entries(nvReasons).sort(([x], [y]) => cmp(x, y)).map(([r, n]) => `${REASON_NAMES[lang][r] ?? r}: ${n}`).join(", ")));
  notCovered.push(NC.tags);
  if (run.fixtures !== false) notCovered.push(NC.fixtures);

  const lv = [
    { id: "L0", title: T.layers.L0, type: "tree", kinds: ["tenant", "managementGroup", "subscription"] },
    { id: "L1", title: T.layers.L1, type: "containers", per: "subscription", groupKind: "resourceGroup", maxPages: 12 },
    { id: "L2", title: T.layers.L2, type: "containers", kinds: NETWORK_KINDS, groupKind: "subscription" },
  ].filter((l) => levels.includes(l.id));
  return {
    schemaVersion: 1,
    title: (title ?? (mode === "dependencies" ? T.titleDeps(run.runId) : T.title(run.runId))).slice(0, 200),
    source: {
      kind: "azure-waf-review", mode, runId: run.runId, fixtures: run.fixtures !== false, redact: run.redact, engineVersion: ENGINE_VERSION, catalogSha256: catalog.sha256.slice(0, 12),
      manifestSha256: sha256(readFileSync(join(runDir, "collected", "manifest.json"))).slice(0, 16), lang,
      scope: { visible: scope.visible ?? null, expected: scope.expected ?? null, complete: scope.complete ?? null },
      notVerified: nv, unparsedLines: unparsed,
      truncated: { resourcesDrawn: kept.size, resourcesOmitted: ov ? 0 : omitted }, labelsCut,
      inventory: ov ? { collected: true, queriesCut: invData.cut, queriesFailed: invData.bad.map((b) => b.id), folded: ov.stats.folded, groupsOmitted: ov.stats.groupsOmitted, edgesDrawn: edges.length, edgesOmitted } : { collected: false },
      severity: sev.used ? { used: true } : { used: false, reason: sev.reason },
    },
    nodes,
    edges,
    levels: lv,
    notCovered,
  };
}
