// The collector: runs the catalog's checks through a transport, pages to disk in parts of at most 1 MiB, and ends each check in
// exactly one state. A failure at any page of `evaluated` or `violations` voids the whole check (no partial pass or fail).
// No `az`, no network here: the transport does that. The wait and the clock are injected, so tests need no real time.
import { createHash } from "node:crypto";
import { monitorWindow } from "./azread.mjs";
import { existsSync, readdirSync } from "node:fs";
import { assertNotLink, makeDirectory, moveFile, removeEntry, writeNew } from "./run-files.mjs";
import { join } from "node:path";
import { antiJoinPlan, PILLARS, inventoryQuerySha, querySha } from "./catalog.mjs";
import { lex } from "./kql.mjs";
import { projectRow } from "./redact.mjs";
import { readRegular, GUID_RE, UsageError, sha256, writeJsonFile } from "./util.mjs";

export const ENGINE_VERSION = "0.1.0";
/** The sealed manifest says the whole budget of the run is spent (it is cumulative over every collect of the run). */
export class BudgetSpent extends Error {}
export const MIB = 1024 * 1024;
/** A part closes before it would pass 1 MiB minus a margin of 8 KiB (the verifier of assessment-report refuses a file over 1 MiB). */
export const PART_MAX_BYTES = MIB - 8 * 1024;
export const PAGE_SIZE = 1000;
export const MAX_WAIT_TOTAL_MS = 180_000;
const BACKOFF_MS = [1000, 2000, 4000, 8000, 16000, 30000];
const PART_RE = /^([A-Z]{2}-[A-Z]{1,5}-\d{3})\.(\d{3})\.jsonl$/;

class Void extends Error {
  constructor(reason, error = null, extra = {}) {
    super(reason);
    this.reason = reason;
    this.error = error;
    this.extra = extra;
  }
}

const sortedHash = (list) => sha256([...list].sort().join("\n"));

function scopeInfo(scope) {
  return scope.kind === "managementGroup" ? { kind: "managementGroup", id: scope.managementGroup } : { kind: "subscriptions", subscriptionsSha256: sortedHash(scope.subscriptions), count: scope.subscriptions.length };
}
const scopeFields = (scope) => (scope.kind === "managementGroup" ? { managementGroups: [scope.managementGroup] } : { subscriptions: scope.subscriptions });

/** Removes every part of a check (a stale run, or the partial parts of a voided one). */
export function removeParts(collectedDir, id) {
  assertNotLink(collectedDir);
  if (!existsSync(collectedDir)) return;
  for (const f of readdirSync(collectedDir)) if (f.startsWith(`${id}.`) && PART_RE.test(f)) {
    const part = join(collectedDir, f);
    assertNotLink(part);
    removeEntry(part, { force: true });
  }
  removeEntry(join(collectedDir, `.tmp-${id}`), { recursive: true, force: true });
}

/** One transport call with bounded retries. Backoff on 429 and on transient errors, never on a header. */
async function call(fn, st) {
  let attempt = 0;
  for (;;) {
    if (st.budget.remaining <= 0) throw new Void("error", { class: "budget", status: null }, { budget: true });
    st.budget.remaining--;
    st.budget.used = (st.budget.used ?? 0) + 1;
    let r;
    try {
      r = await fn();
    } catch (e) {
      throw new Void("error", { class: "refused", status: null });
    }
    if (r.status === 200) return r;
    const cls = r.errorClass ?? "error";
    if (cls === "timeout") return { timeout: true };
    if (r.status === 403 || cls === "no-permission") throw new Void("no-permission", { class: "no-permission", status: 403 });
    const retryable = r.status === 429 || cls === "throttled" || cls === "network" || (typeof r.status === "number" && r.status >= 500);
    if (!retryable) throw new Void("error", { class: cls, status: r.status ?? null });
    const wait = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)];
    if (st.waited + wait > MAX_WAIT_TOTAL_MS) throw new Void("error", { class: cls, status: r.status ?? null });
    st.waited += wait;
    attempt++;
    st.retries.push({ reason: r.status === 429 ? "throttled" : "transient", waitMs: wait });
    await st.sleep(wait);
  }
}

const isTruncated = (b) => b?.resultTruncated === true || String(b?.resultTruncated).toLowerCase() === "true";

/** All pages of one Resource Graph query on one scope. @returns {{rows: object[], pages: number}|{timeout: true}} */
async function argQuery(check, role, scopeParts, transport, st, query = check.sources.collector[role]) {
  const lim = check.limits;
  const rows = [];
  const side = role === "left" || role === "right";
  let expected;
  let cursor = null;
  let pages = 0;
  for (;;) {
    const req = { query, ...scopeParts, options: { $top: PAGE_SIZE, ...(cursor ? { $skipToken: cursor } : {}), resultFormat: "objectArray" } };
    const r = await call(() => transport.resourceGraph(req, { checkId: check.id, role, page: pages + 1 }), st);
    if (r.timeout) return { timeout: true };
    const data = r.body?.data;
    if (!Array.isArray(data)) throw new Void("error", { class: "format", status: 200 });
    pages++;
    rows.push(...data);
    const next = r.body?.$skipToken || null;
    // an inventory query (lim.soft) keeps what it read up to the ceiling and says it was cut; a check voids instead
    const stop = () => { if (!lim.soft) throw new Void("truncated"); return { rows: rows.slice(0, lim.maxRows), pages, truncated: true }; };
    if (isTruncated(r.body) && !next) return stop();
    if (side) {
      const { count, totalRecords } = r.body;
      if (count !== undefined && count !== data.length) return stop();
      if (totalRecords !== undefined) {
        expected ??= totalRecords;
        if (totalRecords !== expected) return stop();
      }
      if (!next && expected !== undefined && rows.length !== expected) return stop();
    }
    if (rows.length > lim.maxRows) return stop();
    if (!next) return { rows, pages };
    if (pages >= lim.maxPages) return stop();
    cursor = next;
  }
}

/** Runs one role, splitting the scope per subscription once if the first attempt times out. */
async function roleQuery(check, role, scope, transport, st, query = check.sources.collector[role]) {
  const whole = await argQuery(check, role, scopeFields(scope), transport, st, query);
  if (!whole.timeout) return whole;
  if (scope.kind !== "subscriptions" || scope.subscriptions.length < 2) throw new Void("timeout", { class: "timeout", status: null });
  st.retries.push({ reason: "timeout", split: "per-subscription", role });
  const rows = [];
  let pages = 0;
  let truncated = false;
  for (const sub of scope.subscriptions) {
    const part = await argQuery(check, role, { subscriptions: [sub] }, transport, st, query);
    if (part.timeout) throw new Void("timeout", { class: "timeout", status: null });
    rows.push(...part.rows);
    pages += part.pages;
    if ((role === "left" || role === "right") && pages > check.limits.maxPages) throw new Void("truncated");
    truncated ||= Boolean(part.truncated);
    // the ceiling holds for the whole answer, not per subscription; a ranked (count) answer keeps its top rows, the others stop
    if (rows.length > check.limits.maxRows) {
      if (!check.limits.soft) throw new Void("truncated");
      truncated = true;
      if (check.rank) rows.sort(check.rank).length = check.limits.maxRows;
      else { rows.length = check.limits.maxRows; break; }
    }
  }
  return { rows, pages, split: true, truncated };
}

/** Writes rows as parts of at most PART_MAX_BYTES under a temp folder; moved into place by the caller on success. */
function writeParts(check, rows, collectedDir, redact, aliaser) {
  const tmpDir = join(collectedDir, `.tmp-${check.id}`);
  removeEntry(tmpDir, { recursive: true, force: true });
  makeDirectory(tmpDir, { recursive: true, mode: 0o700 });
  const parts = [];
  let cur = null;
  let redactions = 0;
  let pseudonymized = 0;
  const dropped = {};
  const open = () => {
    if (parts.length >= check.limits.maxParts) throw new Void("truncated");
    cur = { name: `${check.id}.${String(parts.length + 1).padStart(3, "0")}.jsonl`, chunks: [], bytes: 0, lines: 0 };
    parts.push(cur);
  };
  open();
  for (const raw of rows) {
    const p = projectRow(raw, check.outputFields, { mode: redact.mode, runId: redact.runId, aliaser });
    redactions += p.redactions;
    pseudonymized += p.pseudonymized;
    for (const d of p.dropped) dropped[d] = (dropped[d] ?? 0) + 1;
    const line = Buffer.from(`${JSON.stringify(p.row)}\n`, "utf8");
    if (cur.bytes + line.length > PART_MAX_BYTES && cur.lines > 0) open();
    cur.chunks.push(line);
    cur.bytes += line.length;
    cur.lines++;
  }
  const sealed = parts.map((p) => {
    const buf = Buffer.concat(p.chunks);
    writeNew(join(tmpDir, p.name), buf, { mode: 0o600 });
    return { name: p.name, lines: p.lines, sha256: createHash("sha256").update(buf).digest("hex") };
  });
  return { tmpDir, parts: sealed, redactions, pseudonymized, dropped };
}

const num = (rows) => {
  const n = rows?.[0]?.n;
  return typeof n === "number" && Number.isFinite(n) && n >= 0 ? n : null;
};

async function runRest(check, scope, transport, st, onProgress = null) {
  const url = check.sources.collector.url;
  const rows = [];
  let n = 0;
  let pages = 0;
  const subTotal = scope.subscriptions.length;
  for (let i = 0; i < subTotal; i++) {
    const sub = scope.subscriptions[i];
    if (!GUID_RE.test(sub)) throw new Void("error", { class: "invalid-subscription", status: null });
    const target = url.replace("{subscriptionId}", sub);
    const r = await call(() => transport.restGet(target, { checkId: check.id, role: "violations", subscription: sub }), st);
    if (r.timeout) throw new Void("timeout", { class: "timeout", status: null });
    pages++;
    if (!Array.isArray(r.body?.value)) throw new Void("error", { class: "format", status: 200 });
    n++;
    if (!r.body.value.length) rows.push({ id: `/subscriptions/${sub}`, subscriptionId: sub });
    if (r.body.nextLink) throw new Void("truncated"); // paging of a REST list is not followed in v1
    onProgress?.({ phase: "item", checkId: check.id, subDone: i + 1, subTotal, queries: st.budget.used ?? 0 });
  }
  return { evaluated: n, rows, pages: { evaluated: pages, violations: pages } };
}


async function runMonitorMetrics(check, scope, transport, st, now, onProgress = null) {
  const col = check.sources.collector;
  const ev = await roleQuery(check, "evaluated", scope, transport, st, col.resourceQuery);
  const rows = [];
  let vPages = 0;
  const round2 = (v) => Math.round(v * 100) / 100;
  const targets = ev.rows.filter((r) => col.targets[String(r.resourceType ?? "").toLowerCase()]);
  const timespan = monitorWindow(Date.parse(now()));
  const subTotal = targets.length;
  for (let i = 0; i < subTotal; i++) {
    const r = targets[i];
    const cfg = col.targets[String(r.resourceType ?? "").toLowerCase()];
    const metricParam = cfg.metric.replace(/ /g, "+");
    const url = `https://management.azure.com${r.id}/providers/microsoft.insights/metrics?api-version=2023-10-01&timespan=${timespan}&interval=P1D&metricnames=${metricParam}&aggregation=Average,Maximum`;
    const res = await call(() => transport.restGet(url, { checkId: check.id, role: "metrics", resourceId: r.id, subscription: r.subscriptionId }), st);
    if (res.timeout) throw new Void("timeout", { class: "timeout", status: null });
    vPages++;
    const series = res.body?.value?.[0]?.timeseries ?? [];
    let sumAvg = 0;
    let avgCount = 0;
    let maxVal = null;
    for (const ts of series) {
      for (const pt of ts.data ?? []) {
        if (typeof pt.average === "number" && Number.isFinite(pt.average)) { sumAvg += pt.average; avgCount++; }
        if (typeof pt.maximum === "number" && Number.isFinite(pt.maximum)) maxVal = maxVal === null ? pt.maximum : Math.max(maxVal, pt.maximum);
      }
    }
    onProgress?.({ phase: "item", checkId: check.id, subDone: i + 1, subTotal, queries: st.budget.used ?? 0 });
    if (avgCount === 0 && maxVal === null) continue;
    const avgUtilization = avgCount > 0 ? round2(sumAvg / avgCount) : round2(maxVal);
    const maxUtilization = maxVal !== null ? round2(maxVal) : avgUtilization;
    const sampleDays = Math.max(avgCount, maxVal !== null ? 1 : 0);
    const hit = col.mode === "underutilized"
      ? maxUtilization <= col.maxThreshold && avgUtilization <= col.avgThreshold
      : maxUtilization >= col.maxThreshold || avgUtilization >= col.avgThreshold;
    if (hit) rows.push({ id: r.id, name: r.name, subscriptionId: r.subscriptionId, resourceGroup: r.resourceGroup, location: r.location, resourceType: r.resourceType, metricName: cfg.metric, avgUtilization, maxUtilization, sampleDays });
  }
  return { evaluated: ev.rows.length, rows, pages: { evaluated: ev.pages, violations: vPages } };
}

async function runGraphRead(check, scope, transport, st, now, onProgress = null) {
  if (typeof transport.graphGet !== "function") throw new Void("no-permission", { class: "no-permission", status: 403 });
  const col = check.sources.collector;
  const ev = await roleQuery(check, "evaluated", scope, transport, st, col.userQuery);
  const seen = new Map();
  for (const r of ev.rows) {
    const pid = String(r.principalId ?? "").trim();
    if (GUID_RE.test(pid) && !seen.has(pid.toLowerCase())) seen.set(pid.toLowerCase(), { principalId: pid, subscriptionId: r.subscriptionId });
  }
  const rows = [];
  let vPages = 0;
  const nowMs = Date.parse(now());
  const subTotal = seen.size;
  let subDone = 0;
  for (const { principalId, subscriptionId } of seen.values()) {
    const uUrl = `https://graph.microsoft.com/v1.0/users/${principalId}?$select=id,signInActivity`;
    const uRes = await call(() => transport.graphGet(uUrl, { checkId: check.id, role: "user", principalId }), st);
    if (uRes.timeout) throw new Void("timeout", { class: "timeout", status: null });
    vPages++;
    const gUrl = `https://graph.microsoft.com/v1.0/users/${principalId}/memberOf/$count`;
    const gRes = await call(() => transport.graphGet(gUrl, { checkId: check.id, role: "groups", principalId, eventual: true }), st);
    if (gRes.timeout) throw new Void("timeout", { class: "timeout", status: null });
    vPages++;
    subDone++;
    onProgress?.({ phase: "item", checkId: check.id, subDone, subTotal, queries: st.budget.used ?? 0 });
    const last = uRes.body?.signInActivity?.lastSignInDateTime;
    const lastMs = last ? Date.parse(last) : NaN;
    const daysSinceLastSignIn = Number.isFinite(lastMs) ? Math.max(0, Math.floor((nowMs - lastMs) / 86_400_000)) : null;
    let groupCount = null;
    if (typeof gRes.body === "number" && Number.isFinite(gRes.body)) groupCount = gRes.body;
    else if (typeof gRes.text === "string" && /^\d+$/.test(gRes.text.trim())) groupCount = Number(gRes.text.trim());
    if (daysSinceLastSignIn === null || daysSinceLastSignIn >= col.inactivityDays) {
      rows.push({ id: `/subscriptions/${subscriptionId}/providers/Microsoft.DirectoryServices/users/${principalId}`, subscriptionId, principalId, daysSinceLastSignIn, groupCount });
    }
  }
  return { evaluated: seen.size, rows, pages: { evaluated: ev.pages, violations: vPages } };
}

/** Only the violations of one check, for reverify: the same paging, limits and retries as collect. @returns {Promise<{rows: object[]}|{error: object, reason: string}>} */
export async function fetchViolations({ check, transport, scope, sleep, budget, now = () => new Date().toISOString() }) {
  const st = { budget, sleep, retries: [], waited: 0 };
  try {
    const kind = check.sources.collector.kind;
    if (kind === "rest-get") return { rows: (await runRest(check, scope, transport, st)).rows };
    if (kind === "monitor-metrics") return { rows: (await runMonitorMetrics(check, scope, transport, st, now)).rows };
    if (kind === "graph-read") return { rows: (await runGraphRead(check, scope, transport, st, now)).rows };
    const plan = antiJoinPlan(check);
    if (plan) return { rows: (await runAntiJoin(check, plan, scope, transport, st)).rows };
    return { rows: (await roleQuery(check, "violations", scope, transport, st)).rows };
  } catch (e) {
    if (!(e instanceof Void)) throw e;
    return { error: e.error ?? { class: e.reason, status: null }, reason: e.reason };
  }
}

// A missing match is evidence only after both reads finish. Repeated page rows
// can mask a missing row even if the reported total matches.
async function runAntiJoin(check, plan, scope, transport, st) {
  const left = await roleQuery(check, "left", scope, transport, st, plan.left);
  const right = await roleQuery(check, "right", scope, transport, st, plan.right);
  function keys(rows, field) {
    const seen = new Set();
    return rows.map((row) => {
      if (typeof row?.id !== "string" || !row.id.trim() || typeof row[field] !== "string" || !row[field].trim())
        throw new Void("error", { class: "format", status: 200 });
      const id = row.id.toLowerCase();
      if (seen.has(id)) throw new Void("truncated");
      seen.add(id);
      return row[field].toLowerCase();
    });
  }
  const matches = new Set(keys(right.rows, plan.rightKey));
  const candidates = keys(left.rows, plan.leftKey);
  return {
    evaluated: left.rows.length, rightRows: right.rows.length,
    pages: { evaluated: left.pages, violations: right.pages },
    rows: left.rows.filter((_, i) => !matches.has(candidates[i])),
  };
}

/** True when the violations query joins another table: the size of the right side is not documented (risk R, manual test M-3). */
export const usesJoin = (check) => check.sources.collector?.kind === "arg" && /\bjoin\b/i.test(lex(check.sources.collector.violations).blank);

/**
 * Runs one collector check and returns its manifest entry. Parts are written under `collectedDir`; a voided check leaves none.
 * @returns {Promise<object>}
 */
export async function collectCheck({ check, transport, scope, collectedDir, redact, sleep, now, budget, aliaser = null, onProgress = null }) {
  const st = { budget, sleep, retries: [], waited: 0 };
  const entry = {
    checkId: check.id, pillar: check.pillar, source: "collector", startedAt: now(), querySha256: querySha(check),
    scope: scopeInfo(scope), visibleSubscriptions: scope.visible, expectedSubscriptions: scope.expected, scopeComplete: scope.complete,
    pages: { evaluated: 0, violations: 0 }, retries: st.retries, redactions: 0,
    ...(usesJoin(check) ? { joinRisk: true } : {}),
  };
  const voided = (reason, error) => {
    removeParts(collectedDir, check.id);
    return { ...entry, state: "not-verified", reason, ...(error ? { error } : {}), finishedAt: now() };
  };
  try {
    makeDirectory(collectedDir, { recursive: true, mode: 0o700 });
    const plan = antiJoinPlan(check);
    let evaluated;
    let rows;
    if (check.sources.collector.kind === "rest-get") {
      const r = await runRest(check, scope, transport, st, onProgress);
      evaluated = r.evaluated; rows = r.rows; entry.pages = r.pages;
    } else if (check.sources.collector.kind === "monitor-metrics") {
      const r = await runMonitorMetrics(check, scope, transport, st, now, onProgress);
      evaluated = r.evaluated; rows = r.rows; entry.pages = r.pages;
    } else if (check.sources.collector.kind === "graph-read") {
      const r = await runGraphRead(check, scope, transport, st, now, onProgress);
      evaluated = r.evaluated; rows = r.rows; entry.pages = r.pages;
    } else if (plan) {
      const result = await runAntiJoin(check, plan, scope, transport, st);
      entry.pages = result.pages;
      entry.antiJoin = { rightRows: result.rightRows };
      evaluated = result.evaluated;
      rows = result.rows;
    } else {
      const ev = await roleQuery(check, "evaluated", scope, transport, st);
      entry.pages.evaluated = ev.pages;
      // the evaluated query counts; after a per-subscription split the counts are summed
      evaluated = ev.split ? (ev.rows.every((r) => num([r]) !== null) && ev.rows.length ? ev.rows.reduce((a, r) => a + num([r]), 0) : null) : num(ev.rows);
      if (evaluated === null) throw new Void("error", { class: "format", status: 200 });
      const vi = await roleQuery(check, "violations", scope, transport, st);
      entry.pages.violations = vi.pages;
      rows = vi.rows;
    }
    entry.evaluated = evaluated;
    entry.violations = rows.length;
    if (rows.length && evaluated === 0) throw new Void("error", { class: "inconsistent", status: null });

    const incomplete = !scope.complete;
    const clean = rows.length === 0;
    if (clean && incomplete) return voided("scope-incomplete", null);
    removeParts(collectedDir, check.id);
    const w = writeParts(check, rows, collectedDir, redact, aliaser);
    for (const p of w.parts) moveFile(join(w.tmpDir, p.name), join(collectedDir, p.name));
    removeEntry(w.tmpDir, { recursive: true, force: true });
    entry.parts = w.parts;
    entry.redactions = w.redactions;
    if (w.pseudonymized) entry.tagsPseudonymized = w.pseudonymized;
    if (Object.keys(w.dropped).length) entry.dropped = w.dropped;
    entry.state = rows.length ? "fail" : evaluated > 0 ? "pass" : "not-applicable";
    entry.truncated = false;
    entry.finishedAt = now();
    return entry;
  } catch (e) {
    if (!(e instanceof Void)) throw e;
    removeParts(collectedDir, check.id);
    const out = voided(e.reason, e.error);
    out.truncated = e.reason === "truncated";
    if (e.extra.budget) out.budgetStop = true;
    return out;
  }
}

const cmpRows = (a, b, names) => { for (const k of names) if (k !== "n" && String(a[k] ?? "") !== String(b[k] ?? "")) return String(a[k] ?? "") < String(b[k] ?? "") ? -1 : 1; return 0; };
/**
 * The inventory stage: each query of catalog/inventory.json ends in its own state (ok, truncated, not-verified), written as parts like a check's
 * and sealed under manifest.inventory. A failure of one query never voids a check, and a cut at the row ceiling is declared, never silent.
 */
export async function collectInventory({ catalog, transport, scope, collectedDir, redact, sleep, now, budget, aliaser = null, resume = false, prior = null }) {
  const inv = catalog.inventory;
  const out = { schema: "waf-inventory/1", startedAt: now(), scopeComplete: scope.complete, visibleSubscriptions: scope.visible, expectedSubscriptions: scope.expected, limits: inv.limits, entries: {} };
  makeDirectory(collectedDir, { recursive: true, mode: 0o700 });
  for (const q of inv.queries) {
    const was = prior?.entries?.[q.id];
    if (resume && was && was.querySha256 === inventoryQuerySha(q) && ["ok", "truncated"].includes(was.state) && partsValid(collectedDir, was)) { out.entries[q.id] = was; continue; }
    const st = { budget, sleep, retries: [], waited: 0 }; // the wait allowance is per query
    const names = q.outputFields.map((f) => f.name);
    const rank = q.kind === "count" ? (a, b) => b.n - a.n || cmpRows(a, b, names) : null; // n desc, then the by-columns: the order the query asks for
    const check = { id: q.id, outputFields: q.outputFields, limits: { ...inv.limits, soft: true }, rank, sources: { collector: { violations: q.query } } };
    const e = { state: "ok", querySha256: inventoryQuerySha(q), rows: 0, pages: 0, truncated: false, redactions: 0 };
    removeParts(collectedDir, q.id);
    try {
      const r = await roleQuery(check, "violations", scope, transport, st);
      const rows = (rank ? [...r.rows].sort(rank) : r.rows).slice(0, inv.limits.maxRows);
      e.pages = r.pages;
      e.truncated = Boolean(r.truncated) || r.rows.length > rows.length;
      const w = writeParts(check, rows, collectedDir, redact, aliaser);
      for (const p of w.parts) moveFile(join(w.tmpDir, p.name), join(collectedDir, p.name));
      removeEntry(w.tmpDir, { recursive: true, force: true });
      Object.assign(e, { state: e.truncated ? "truncated" : "ok", rows: rows.length, parts: w.parts, redactions: w.redactions, ...(Object.keys(w.dropped).length ? { dropped: w.dropped } : {}) });
    } catch (x) {
      if (!(x instanceof Void)) throw x;
      removeParts(collectedDir, q.id);
      Object.assign(e, { state: "not-verified", reason: x.reason, ...(x.error ? { error: x.error } : {}) });
    }
    e.finishedAt = now();
    out.entries[q.id] = e;
  }
  out.finishedAt = now();
  return out;
}

/** A resume trusts a finished check (its parts exist and match their hashes) or a fixed answer (no API, needs a questionnaire). It runs the rest again. */
export function partsValid(collectedDir, entry) {
  const finished = ["fail", "pass", "not-applicable", "ok", "truncated"].includes(entry.state);
  if (!finished) return entry.state === "needs-questionnaire" || (entry.state === "not-verified" && entry.reason === "no-api");
  for (const p of entry.parts) {
    const f = join(collectedDir, p.name);
    if (!existsSync(f)) return false;
    if (sha256(readRegular(f)) !== p.sha256) return false;
  }
  return true;
}

/**
 * Runs the checks of the chosen pillars. `only` limits it to ids; `resume` skips checks whose entry is still valid.
 * Writes collected/manifest.json after every check, so an interrupted run resumes.
 */
export async function runCollect({ runDir, catalog, transport, scope, pillars = PILLARS, only = null, resume = false, redact, runSha256 = null, consentSha256 = null, stagesSkipped = [], queryBudget = 6000, sleep, now = () => new Date().toISOString(), aliaser = null, azVersion = "unknown", fixtures = false, onProgress = null, inventory = true }) {
  const collectedDir = join(runDir, "collected");
  for (const sub of scope.subscriptions ?? []) if (!GUID_RE.test(sub)) throw new UsageError(`subscription id ${JSON.stringify(String(sub).slice(0, 60))} is not a GUID`);
  makeDirectory(collectedDir, { recursive: true, mode: 0o700 });
  if (only) {
    const unknown = only.filter((id) => !catalog.checks.some((c) => c.id === id));
    if (unknown.length) throw new UsageError(`unknown check id(s): ${unknown.join(", ")}. Valid ids: ${catalog.checks.map((c) => c.id).join(", ")}`);
  }
  const manifestPath = join(collectedDir, "manifest.json");
  let manifest = null;
  assertNotLink(manifestPath);
  if (existsSync(manifestPath)) {
    try { manifest = JSON.parse(readRegular(manifestPath).toString("utf8")); } catch { manifest = null; }
  }
  if (!manifest || manifest.catalog?.sha256 !== catalog.sha256) manifest = null;
  if (manifest) {
    // an existing manifest is reused only for the same run: the same run id, redaction mode and sealed run.json
    if (manifest.runId !== redact.runId) throw new Error(`the manifest belongs to run id ${JSON.stringify(manifest.runId)}, not ${JSON.stringify(redact.runId)}; refusing to reuse it`);
    if (manifest.redact !== redact.mode) throw new Error(`the manifest was written with redact=${manifest.redact} and this run says redact=${redact.mode}; refusing to reuse it`);
    if (runSha256 && manifest.run?.sha256 !== runSha256) throw new Error("run.json changed since the manifest was written (the run hash differs); refusing to reuse the sealed checks. Plan a new run.");
  }
  manifest ??= { schema: "waf-manifest/1", runId: redact.runId, run: { sha256: runSha256 }, consent: consentSha256 ? { sha256: consentSha256 } : null, stagesSkipped, engineVersion: ENGINE_VERSION, azVersion, redact: redact.mode, fixtures, catalog: { version: catalog.version, sha256: catalog.sha256, files: catalog.files }, checks: {} };
  manifest.generatedAt = now();
  // the budget is the run's, not the invocation's: what earlier collects spent (manifest.queries) is already gone
  const spent = manifest.queries ?? 0;
  if (spent >= queryBudget) throw new BudgetSpent(`the query budget of this run (${queryBudget}) is spent: earlier collects used ${spent}. Nothing was asked of Azure. Ask the user for a new consent with a larger budget, or use --resume if checks are missing and budget remains.`);
  const budget = { remaining: queryBudget - spent, used: 0 };
  const todo = catalog.checks.filter((c) => pillars.includes(c.pillar) && (!only || only.includes(c.id)));
  const total = todo.length;
  const notDone = [];
  let budgetReached = false;
  const save = () => writeJsonFile(manifestPath, manifest);
  // the inventory is collected once per run, with a full collect (all pillars, no --check), before the checks, so a budget stop never costs it
  if (inventory && !only && catalog.inventory) {
    // a slice of the budget is the inventory's, so it can never leave the checks without queries
    const slice = { remaining: Math.min(Math.floor(budget.remaining / 4), 300), used: 0 };
    manifest.inventory = await collectInventory({ catalog, transport, scope, collectedDir, redact, sleep, now, budget: slice, aliaser, resume, prior: manifest.inventory });
    budget.remaining -= slice.used;
    budget.used += slice.used;
    delete manifest.inventoryOmitted;
    save();
  } else if (!manifest.inventory) { manifest.inventoryOmitted = only ? "check" : "pillar"; save(); } // a collect that skips the inventory says so
  const stateOf = (e) => (e.state === "not-verified" ? `not-verified:${e.reason}` : e.state);

  for (let i = 0; i < total; i++) {
    const check = todo[i];
    const index = i + 1;
    const prior = manifest.checks[check.id];
    if (resume && prior && prior.catalogSha256 === catalog.sha256 && partsValid(collectedDir, prior)) {
      onProgress?.({ phase: "done", checkId: check.id, index, total, state: stateOf(prior), queries: budget.used });
      continue;
    }
    if (budgetReached) {
      notDone.push(check.id);
      onProgress?.({ phase: "done", checkId: check.id, index, total, state: "budget-stop", queries: budget.used });
      continue;
    }
    const col = check.sources.collector;
    const base = { checkId: check.id, pillar: check.pillar, catalogSha256: catalog.sha256 };
    if (!col || col.kind === "az-read") {
      removeParts(collectedDir, check.id);
      const entry = col
        ? { ...base, source: "none", state: "not-verified", reason: "no-api", note: "az-read checks are not run as catalog checks in v1" }
        : check.chain.includes("questionnaire")
          ? { ...base, source: "questionnaire", state: "needs-questionnaire" }
          : { ...base, source: "none", state: "not-verified", reason: "no-api", note: check.noApi };
      manifest.checks[check.id] = entry;
      save();
      onProgress?.({ phase: "done", checkId: check.id, index, total, state: stateOf(entry), queries: budget.used });
      continue;
    }
    const need = col.kind === "rest-get" ? Math.max(scope.subscriptions.length, 1) : 2;
    if (budget.remaining < need) {
      budgetReached = true;
      notDone.push(check.id);
      onProgress?.({ phase: "done", checkId: check.id, index, total, state: "budget-stop", queries: budget.used });
      continue;
    }
    onProgress?.({ phase: "start", checkId: check.id, index, total, queries: budget.used });
    const e = await collectCheck({
      check, transport, scope, collectedDir, redact, sleep, now, budget, aliaser,
      onProgress: onProgress ? (ev) => onProgress({ ...ev, index, total }) : null,
    });
    if (e.budgetStop) {
      budgetReached = true;
      notDone.push(check.id);
      save();
      onProgress?.({ phase: "done", checkId: check.id, index, total, state: "budget-stop", queries: budget.used });
      continue;
    }
    manifest.checks[check.id] = { ...base, ...e };
    save();
    onProgress?.({ phase: "done", checkId: check.id, index, total, state: stateOf(e), queries: budget.used });
  }
  manifest.queries = (manifest.queries ?? 0) + budget.used;
  save();
  return { manifest, notDone, budgetReached, queries: budget.used, collectedDir };
}
