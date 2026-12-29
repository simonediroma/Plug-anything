// The shipped check catalog: loading, the in-house validator (the rules of catalog/check.schema.json plus the KQL allowlist,
// the projection rules, the host allowlist and the closed az list) and the catalog hash.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { MONITOR_METRIC_NAMES, isAllowedAzVector, isAllowedUrl } from "./azread.mjs";
import { SCALAR, kqlProblems, neverTypeHits, projectionProblems, sourceProblems } from "./kql.mjs";
import { sha256, stableStringify } from "./util.mjs";

export const CATALOG_DIR = fileURLToPath(new URL("../../catalog", import.meta.url));
export const PILLARS = ["security", "reliability", "cost", "operations", "performance"];
const PREFIX = { security: "SE", reliability: "RE", cost: "CO", operations: "OE", performance: "PE" };
export const WAF_CHECKLIST_SIZES = { RE: 10, SE: 12, CO: 14, OE: 11, PE: 12 };
const SOURCES = ["collector", "mcp", "questionnaire"];
const TYPES = ["string", "bool", "number", "enum"];
export const TOP_KEYS = new Set(["id", "pillar", "title", "waf", "wafReason", "chain", "noApi", "sources", "proves", "doesNotProve", "outputFields", "redact", "limits", "requires", "severityHint"]);
const GUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
/** Built-in role definition ids are public constants of Azure (not tenant data) and may appear in a query. */
const BUILTIN_GUIDS = new Set([
  "8e3af657-a8ff-443c-a75c-2fe8c4bcb635", // Owner
  "b24988ac-6180-42a0-ab88-20f7382dd24c", // Contributor
  "18d7d88d-d35e-4fb5-a5c3-7773c20a72d9", // User Access Administrator
]);
const isStr = (v) => typeof v === "string" && v.trim() !== "";

// Only these reviewed anti-joins may be split. Keep the original KQL as the
// specification of the comparison and reject changes to its shape at load time.
const ANTI_JOINS = new Map([
  ["SE-GOV-001", ["subscriptionId", null]],
  ["RE-BKP-001", ["vmKey", "sourceResourceId"]],
  ["PE-ASP-001", ["planKey", "targetResourceUri"]],
]);

export function antiJoinPlan(check) {
  const spec = ANTI_JOINS.get(check.id);
  if (!spec) return null;
  const [key, property] = spec;
  const col = check.sources.collector;
  const base = col.evaluated.replace(/ \| summarize n=count\(\)$/, "");
  const left = base + (property ? ` | extend ${key}=tolower(id)` : "");
  const prefix = left + " | join kind=leftouter (";
  const target = property ? `${key}=tolower(tostring(properties.${property}))` : key;
  const marker = ` | extend ${property ? target + ', ' : ''}hitR='y' | project ${key}, hitR) on ${key} | where isempty(hitR) | project `;
  const [before, fields, extra] = col.violations.split(marker);
  if (!before.startsWith(prefix) || !fields || extra !== undefined) throw new Error("unexpected anti-join shape");
  const source = before.slice(prefix.length);
  if (!/^\w+ \| where type =~ '[a-z./]+'$/.test(source)) throw new Error("unexpected anti-join source");
  return {
    left: `${base} | project ${fields} | order by id asc`,
    right: `${source} | project id, ${target} | order by id asc`,
    leftKey: property ? "id" : key, rightKey: key,
  };
}

/** @returns {string[]} problems of one check (empty when valid) */
export function validateCheck(check, { wafIds = new Set() } = {}) {
  const p = [];
  const c = check ?? {};
  const at = (m) => p.push(m);
  for (const k of Object.keys(c)) if (!TOP_KEYS.has(k)) at(`unknown key "${k}"`);
  if (!/^[A-Z]{2}-[A-Z]{1,5}-\d{3}$/.test(c.id ?? "")) at(`id "${c.id}" must look like SE-STG-001`);
  if (!PILLARS.includes(c.pillar)) at(`pillar "${c.pillar}" must be one of ${PILLARS.join(", ")}`);
  else if (c.id && !c.id.startsWith(`${PREFIX[c.pillar]}-`)) at(`id "${c.id}" does not start with ${PREFIX[c.pillar]}- (pillar ${c.pillar})`);
  if (!isStr(c.title)) at("title is required");
  if (!isStr(c.proves)) at("proves is required");
  if (!isStr(c.doesNotProve)) at("doesNotProve is required");

  // WAF mapping: IDs with a doc date and a reason, or [] with a reason
  if (!Array.isArray(c.waf)) at("waf must be a list (use [] with wafReason)");
  else if (!c.waf.length) { if (!isStr(c.wafReason)) at("waf is [] so wafReason must say why"); }
  else
    c.waf.forEach((w, i) => {
      if (!wafIds.has(w?.id)) at(`waf[${i}].id "${w?.id}" is not in the shipped list of WAF ids`);
      if (w?.framework !== "azure-waf") at(`waf[${i}].framework must be azure-waf`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(w?.docDate ?? "")) at(`waf[${i}].docDate must be YYYY-MM-DD`);
      if (!/^https:\/\/learn\.microsoft\.com\//.test(w?.url ?? "")) at(`waf[${i}].url must be a learn.microsoft.com https URL`);
      if (!["primary", "related"].includes(w?.relation)) at(`waf[${i}].relation must be primary or related`);
      if (!isStr(w?.why)) at(`waf[${i}].why must say why this check maps to the id`);
    });

  // chain and sources
  const chain = c.chain;
  if (!Array.isArray(chain) || chain.some((s) => !SOURCES.includes(s))) at(`chain must be a list of ${SOURCES.join(", ")}`);
  else {
    if (chain.includes("mcp") && !chain.includes("collector")) at("chain: mcp may only follow collector (the collector is the production path)");
    else if (chain.includes("mcp") && chain.indexOf("mcp") < chain.indexOf("collector")) at("chain: collector must come before mcp");
    if (!chain.length && !isStr(c.noApi)) at("an empty chain needs noApi: the reason nothing can read it");
    if (new Set(chain).size !== chain.length) at("chain repeats a source");
  }
  const src = c.sources ?? {};
  const col = src.collector;
  if (Array.isArray(chain)) {
    if (chain.includes("collector") !== Boolean(col)) at("sources.collector must exist exactly when chain lists collector");
    if (chain.includes("questionnaire")) {
      const q = src.questionnaire;
      if (!isStr(q?.id) || !/^Q-/.test(q.id)) at("sources.questionnaire.id must start with Q-");
      if (!isStr(q?.text?.en) || !isStr(q?.text?.["pt-BR"])) at("sources.questionnaire.text needs en and pt-BR");
    }
    if (chain.includes("mcp") && !(isStr(src.mcp?.namespace) && isStr(src.mcp?.command) && isStr(src.mcp?.equivalence))) at("sources.mcp needs namespace, command and equivalence");
  }
  if (col) {
    if (!["arg", "rest-get", "az-read", "monitor-metrics", "graph-read"].includes(col.kind)) at(`sources.collector.kind "${col.kind}" is not arg, rest-get, az-read, monitor-metrics or graph-read`);
    if (col.kind === "arg") {
      if (col.scope !== "tenant") at("an arg check has scope tenant");
      if (ANTI_JOINS.has(c.id)) {
        try {
          const plan = antiJoinPlan(c);
          for (const side of ["left", "right"]) for (const m of kqlProblems(plan[side])) at(`${side}: ${m}`);
          for (const m of projectionProblems(plan.left, c.outputFields)) at(`left: ${m}`);
        } catch { at("invalid anti-join plan"); }
      }
      for (const role of ["evaluated", "violations"]) {
        for (const m of kqlProblems(col[role])) at(`${role}: ${m}`);
        for (const g of String(col[role] ?? "").match(GUID) ?? []) if (!/^00000000-0000-0000-0000-\d{12}$/.test(g) && !BUILTIN_GUIDS.has(g.toLowerCase())) at(`${role}: a GUID literal (${g}) is not allowed`);
        for (const t of neverTypeHits(col[role] ?? "")) at(`${role}: the type ${t} is never projected or read in v1`);
      }
      if (!/\|\s*summarize\s+n\s*=\s*count\(\)\s*$/i.test(col.evaluated ?? "")) at("evaluated must end with | summarize n=count()");
      if (Array.isArray(c.outputFields)) for (const m of projectionProblems(col.violations ?? "", c.outputFields)) at(`violations: ${m}`);
    } else if (col.kind === "rest-get") {
      const u = String(col.url ?? "");
      if (!/^https:\/\//.test(u)) at("rest-get url must be https");
      else {
        let host = "";
        try { host = new URL(u.replace(/\{subscriptionId\}/g, "00000000-0000-0000-0000-000000000000")).hostname; } catch { at("rest-get url is not a URL"); }
        if (host && host !== "management.azure.com") at(`rest-get host "${host}" is not management.azure.com (host allowlist)`);
        else if (!/[?&]api-version=[\w.-]+/.test(u)) at("rest-get url needs an api-version");
        else if (!isAllowedUrl(u.replace(/\{subscriptionId\}/g, "00000000-0000-0000-0000-000000000000"), "GET")) at("rest-get url is not on the host allowlist (https://management.azure.com, no credentials in the URL)");
      }
      if (col.scope !== "subscription") at("a rest-get check has scope subscription");
      if (col.violationWhen !== "empty-value") at("rest-get violationWhen must be empty-value");
    } else if (col.kind === "az-read") {
      if (!isAllowedAzVector(col.vector)) at("az-read vector is not on the closed list");
    } else if (col.kind === "monitor-metrics") {
      if (col.scope !== "tenant") at("a monitor-metrics check has scope tenant");
      for (const m of kqlProblems(col.resourceQuery)) at(`resourceQuery: ${m}`);
      for (const g of String(col.resourceQuery ?? "").match(GUID) ?? []) if (!/^00000000-0000-0000-0000-\d{12}$/.test(g) && !BUILTIN_GUIDS.has(g.toLowerCase())) at(`resourceQuery: a GUID literal (${g}) is not allowed`);
      for (const t of neverTypeHits(col.resourceQuery ?? "")) at(`resourceQuery: the type ${t} is never projected or read in v1`);
      if (!col.targets || typeof col.targets !== "object" || !Object.keys(col.targets).length) at("monitor-metrics targets must be a non-empty map");
      else for (const [rt, cfg] of Object.entries(col.targets)) {
        if (!isStr(rt) || !MONITOR_METRIC_NAMES.has(cfg?.metric)) at(`monitor-metrics target "${rt}" has non-allowlisted metric "${cfg?.metric}"`);
      }
      if (!["underutilized", "saturated"].includes(col.mode)) at("monitor-metrics mode must be underutilized or saturated");
      if (typeof col.avgThreshold !== "number" || !Number.isFinite(col.avgThreshold) || col.avgThreshold < 0) at("monitor-metrics avgThreshold must be a non-negative number");
      if (typeof col.maxThreshold !== "number" || !Number.isFinite(col.maxThreshold) || col.maxThreshold < 0) at("monitor-metrics maxThreshold must be a non-negative number");
    } else if (col.kind === "graph-read") {
      if (col.scope !== "tenant") at("a graph-read check has scope tenant");
      for (const m of kqlProblems(col.userQuery)) at(`userQuery: ${m}`);
      for (const g of String(col.userQuery ?? "").match(GUID) ?? []) if (!/^00000000-0000-0000-0000-\d{12}$/.test(g) && !BUILTIN_GUIDS.has(g.toLowerCase())) at(`userQuery: a GUID literal (${g}) is not allowed`);
      for (const t of neverTypeHits(col.userQuery ?? "")) at(`userQuery: the type ${t} is never projected or read in v1`);
      if (!Number.isInteger(col.inactivityDays) || col.inactivityDays < 1) at("graph-read inactivityDays must be a positive integer");
    }
    if (col.kind !== "az-read") {
      const f = c.outputFields;
      if (!Array.isArray(f) || !f.length) at("outputFields is required for a collector check");
      else {
        if (f[0].name !== "id") at("the first output field must be id (the ARM resource id)");
        const seen = new Set();
        f.forEach((x, i) => {
          if (!/^[A-Za-z_]\w*$/.test(x?.name ?? "")) at(`outputFields[${i}].name is not a plain name`);
          if (seen.has(x?.name)) at(`outputFields[${i}] repeats "${x.name}"`);
          seen.add(x?.name);
          if (!TYPES.includes(x?.type)) at(`outputFields[${i}].type "${x?.type}" must be one of ${TYPES.join(", ")}`);
          if (x?.type === "enum" && !(Array.isArray(x.values) && x.values.length && x.values.every(isStr))) at(`outputFields[${i}] is an enum without values`);
          if (x?.alias !== undefined && !["subscription", "resourceGroup", "resource"].includes(x.alias)) at(`outputFields[${i}].alias is not an alias class`);
          for (const k of Object.keys(x ?? {})) if (!["name", "type", "values", "tagKey", "alias", "source"].includes(k)) at(`outputFields[${i}] has an unknown key "${k}"`);
          if (col.kind === "rest-get") for (const m of sourceProblems(x ?? {})) at(m);
        });
      }
      if (!Array.isArray(c.redact)) at("redact must be a list (may be empty)");
      const l = c.limits;
      for (const k of ["maxRows", "maxPages", "maxParts", "timeoutSec"]) if (!Number.isInteger(l?.[k]) || l[k] < 1) at(`limits.${k} must be a positive integer`);
      if (!l) at("limits is required for a collector check");
      if (!Array.isArray(c.requires) || !c.requires.length || !c.requires.every(isStr)) at("requires must list the role the read needs");
    }
  }
  return p;
}

/** Catalog-wide rules. @returns {string[]} */
export function validateCatalog(checks, { wafIds }) {
  const p = [];
  const ids = new Set();
  for (const c of checks) {
    if (ids.has(c.id)) p.push(`${c.id}: duplicate id`);
    ids.add(c.id);
    const qs = c.sources?.questionnaire?.id;
    if (qs && checks.filter((x) => x.sources?.questionnaire?.id === qs).length > 1) p.push(`${c.id}: questionnaire id ${qs} is used twice`);
  }
  for (const pillar of PILLARS) {
    const of = checks.filter((c) => c.pillar === pillar);
    if (!of.length) p.push(`${pillar}: no check`);
    if (!of.some((c) => !c.sources?.collector && c.chain?.includes("questionnaire"))) p.push(`${pillar}: no practice-only questionnaire item`);
  }
  void wafIds;
  return p;
}

/** The two consent reads and the role table: the queries pass the same KQL allowlist, the roles are GUIDs, nothing is both read-only and write-capable. */
export function consentCatalogProblems(consent) {
  const p = [];
  const ids = (consent?.checks ?? []).map((c) => c.id).sort().join(",");
  if (ids !== "CONSENT-ROLES,CONSENT-SUBS") p.push(`checks must be exactly CONSENT-SUBS and CONSENT-ROLES (found ${ids || "none"})`);
  for (const c of consent?.checks ?? []) {
    const q = String(c.query ?? "").replace(c.placeholder ?? "\u0000", "00000000-0000-0000-0000-000000000000");
    for (const m of kqlProblems(q)) p.push(`${c.id}: ${m}`);
    if (c.placeholder && (c.query.match(new RegExp(c.placeholder.replace(/[{}]/g, "\\$&"), "g")) ?? []).length !== 1) p.push(`${c.id}: the placeholder must appear exactly once`);
  }
  const gl = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  for (const kind of ["read", "write"]) for (const [g, name] of Object.entries(consent?.roles?.[kind] ?? {})) if (!gl.test(g) || !isStr(name)) p.push(`roles.${kind}: ${g} is not a lower-case GUID with a name`);
  for (const g of Object.keys(consent?.roles?.read ?? {})) if (g in (consent?.roles?.write ?? {})) p.push(`role ${g} is both read-only and write-capable`);
  if (!Object.keys(consent?.roles?.read ?? {}).length) p.push("roles.read is empty");
  return p;
}

const COUNT_QUERY = /^resources \| summarize n=count\(\) by ((?:subscriptionId|resourceGroup|type)(?:, (?:subscriptionId|resourceGroup|type))*) \| order by n desc((?:, (?:subscriptionId|resourceGroup|type) asc)*)$/;
/** The inventory read set (catalog/inventory.json): the same KQL allowlist and scalar paths as the checks; count queries aggregate, row queries project declared network fields; no tag. @returns {string[]} */
export function validateInventory(inv) {
  const p = [];
  const l = inv?.limits;
  for (const k of ["maxRows", "maxPages", "maxParts"]) if (!Number.isInteger(l?.[k]) || l[k] < 1) p.push(`limits.${k} must be a positive integer`);
  const ids = new Set();
  for (const q of inv?.queries ?? []) {
    const at = (m) => p.push(`${q?.id}: ${m}`);
    for (const k of Object.keys(q)) if (!["id", "title", "kind", "query", "outputFields", "doesNotProve"].includes(k)) at(`unknown key "${k}"`);
    if (!/^IV-[A-Z]{1,5}-\d{3}$/.test(q.id ?? "") || ids.has(q.id)) at("id must look like IV-NET-001 and be unique");
    ids.add(q.id);
    if (!isStr(q.title) || !isStr(q.doesNotProve)) at("title and doesNotProve are required");
    for (const m of kqlProblems(q.query)) at(m);
    for (const g of String(q.query ?? "").match(GUID) ?? []) at(`a GUID literal (${g}) is not allowed`);
    for (const t of neverTypeHits(q.query ?? "")) at(`the type ${t} is never projected or read in v1`);
    const f = q.outputFields;
    if (!Array.isArray(f) || !f.length) { at("outputFields is required"); continue; }
    f.forEach((x) => { if (!["string", "number"].includes(x?.type) || !/^[A-Za-z_]\w*$/.test(x?.name ?? "") || "tagKey" in x) at(`output field ${JSON.stringify(x?.name)} must be a plain string or number, never a tag`); });
    if (q.kind === "count") {
      const m = COUNT_QUERY.exec(q.query ?? "");
      if (!m) at("a count query is: resources | summarize n=count() by subscriptionId|resourceGroup|type[, ...] | order by n desc, <each by-column> asc");
      else if (f.map((x) => x.name).join() !== `${m[1].split(", ").join()},n` || f.at(-1).type !== "number") at("count output fields must be the by-columns, then n (number)");
      else if (m[2].split(", ").filter(Boolean).map((x) => x.replace(" asc", "")).join() !== m[1].split(", ").join()) at("a count query orders by n desc, then every by-column asc (a total order)");
    } else if (q.kind === "rows") {
      if (f[0].name !== "id") at("the first output field must be id");
      if (!/ \| order by id asc$/.test(q.query ?? "")) at("a rows query ends with | order by id asc (a total order)");
      for (const m of projectionProblems(q.query ?? "", f)) at(m);
    } else at('kind must be "count" or "rows"');
  }
  return p;
}

const readJsonFile = (f) => JSON.parse(readFileSync(f, "utf8").replace(/^\uFEFF/, ""));

/** Loads and validates the catalog; throws with every problem, each naming its entry. */
export function loadCatalog(dir = CATALOG_DIR) {
  const index = readJsonFile(join(dir, "index.json"));
  const ids = readJsonFile(join(dir, "waf-ids.json"));
  const twins = readJsonFile(join(dir, "pt-BR.json"));
  const controls = readJsonFile(join(dir, "azure-waf-controls.json"));
  const files = { twinsSha256: sha256(stableStringify(twins)), controlsSha256: sha256(stableStringify(controls)) };
  const azRead = readJsonFile(join(dir, "az-read.json"));
  const consent = readJsonFile(join(dir, "consent.json"));
  const inventory = readJsonFile(join(dir, "inventory.json"));
  const wafIds = new Map();
  for (const [pillar, list] of Object.entries(ids.checklists)) for (const [id, title] of Object.entries(list.ids)) wafIds.set(id, { pillar, title });
  const checks = [];
  const problems = [];
  for (const pillar of PILLARS) {
    const f = join(dir, `${pillar}.json`);
    if (!existsSync(f)) { problems.push(`${pillar}.json is missing`); continue; }
    const file = readJsonFile(f);
    for (const c of file.checks ?? []) {
      for (const m of validateCheck(c, { wafIds: new Set(wafIds.keys()) })) problems.push(`${c?.id ?? "?"}: ${m}`);
      if (c.pillar !== pillar) problems.push(`${c?.id ?? "?"}: pillar ${c.pillar} is in ${pillar}.json`);
      checks.push(c);
    }
  }
  for (const m of validateCatalog(checks, { wafIds })) problems.push(m);
  for (const m of validateInventory(inventory)) problems.push(`inventory.json: ${m}`);
  for (const m of consentCatalogProblems(consent)) problems.push(`consent.json: ${m}`);
  if (problems.length) throw new Error(`catalog is invalid (${problems.length} problem(s)):\n${problems.map((m) => `  - ${m}`).join("\n")}`);
  if (!Array.isArray(controls) || controls.length !== wafIds.size || new Set(controls).size !== wafIds.size || controls.some((id) => !wafIds.has(id))) {
    throw new Error("azure-waf-controls.json must contain every waf-ids.json ID exactly once");
  }
  const sha = sha256(stableStringify({ files, version: index.catalogVersion, checks, antiJoins: checks.map(antiJoinPlan).filter(Boolean), wafIds: ids, azRead, scalarPaths: SCALAR, consent, inventory }));
  return { files, version: index.catalogVersion, sha256: sha, checks, wafIds, azRead: azRead.vectors, consent, inventory };
}

/** Sha-256 of an inventory query (recorded in the manifest, recomputed by seal-check). */
export const inventoryQuerySha = (q) => sha256(q.query);

/** Sha-256 of a check's query text (used in the manifest and recomputed by seal-check). */
export const querySha = (check) => {
  const c = check.sources?.collector;
  const plan = antiJoinPlan(check);
  if (plan) return { evaluated: sha256(plan.left), violations: sha256(stableStringify(plan)) };
  if (c?.kind === "arg") return { evaluated: sha256(c.evaluated), violations: sha256(c.violations) };
  if (c?.kind === "rest-get") return { evaluated: sha256(c.url), violations: sha256(`${c.url}\0${c.violationWhen}`) };
  if (c?.kind === "monitor-metrics") return { evaluated: sha256(c.resourceQuery), violations: sha256(stableStringify({ resourceQuery: c.resourceQuery, targets: c.targets, mode: c.mode, avgThreshold: c.avgThreshold, maxThreshold: c.maxThreshold })) };
  if (c?.kind === "graph-read") return { evaluated: sha256(c.userQuery), violations: sha256(stableStringify({ userQuery: c.userQuery, inactivityDays: c.inactivityDays })) };
  return null;
};
