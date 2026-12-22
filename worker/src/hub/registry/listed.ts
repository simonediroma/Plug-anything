import bundled from "../../../../config/servers.json";
import { isCompany } from "../../lib/access";
import { EXTENSIONS } from "../../site/extensions";
import { NAMESPACE } from "./server-json";

// M24 (CR-9): the company's own MCP servers, from config/servers.json (standard server.json 2025-12-11 objects), listed
// next to the skill servers in company mode only. The hub never proxies them and stores no credential: agents connect
// to each one directly with their own. Every text field is untrusted data. The pipeline (pipeline/servers.ts) checks
// the file on PRs with these same rules plus the full schema; the Worker re-checks them and drops a failing entry.
export type ListedServer = { name: string; version: string; description: string; [field: string]: unknown };

const ORIGIN = EXTENSIONS.find((e) => e.id === "io.pluganything/origin")!.id;
// Query parameter names that could carry a credential: rejected when a name contains one (case-insensitive).
export const CREDENTIAL_PARAMS = ["key", "token", "secret", "password", "auth", "credential", "signature"] as const;
// server.json 2025-12-11 `name`.
const NAME_RE = /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
// URL templates (`https://{tenant}.example.com`) are checked with each variable replaced.
const parseUrl = (s: string): URL | null => (URL.canParse(s.replace(/\{[^{}]*\}/g, "x")) ? new URL(s.replace(/\{[^{}]*\}/g, "x")) : null);

// Every http(s) URL anywhere in the entry: no userinfo, no credential-like query parameter. Errors name the path only.
function urlErrors(value: unknown, at: string): string[] {
  if (typeof value === "string") {
    const url = /^https?:\/\//i.test(value) ? parseUrl(value) : null;
    if (!url) return [];
    const errs: string[] = [];
    if (url.username || url.password) errs.push(`${at}: URL must not carry a user or password`);
    for (const name of url.searchParams.keys()) {
      if (CREDENTIAL_PARAMS.some((c) => name.toLowerCase().includes(c))) errs.push(`${at}: URL query parameter names a credential`);
    }
    return errs;
  }
  if (Array.isArray(value)) return value.flatMap((v, i) => urlErrors(v, `${at}[${i}]`));
  if (isObject(value)) return Object.entries(value).flatMap(([k, v]) => urlErrors(v, `${at}.${k}`));
  return [];
}

// Header and variable inputs may declare what the agent brings (name, description, isSecret), never a value.
function inputErrors(inputs: unknown, at: string): string[] {
  const list = Array.isArray(inputs) ? inputs.map((v, i) => [`${at}[${i}]`, v] as const) : isObject(inputs) ? Object.entries(inputs).map(([k, v]) => [`${at}.${k}`, v] as const) : [];
  return list.flatMap(([path, input]) => {
    if (!isObject(input)) return [];
    const errs = ["value", "default"].filter((k) => k in input).map((k) => `${path}: "${k}" is not allowed: agents bring their own credentials`);
    return [...errs, ...inputErrors(input.variables, `${path}.variables`)];
  });
}

// Rules the Worker and the pipeline share. An empty list = the entry may be listed.
export function listedErrors(entry: unknown): string[] {
  if (!isObject(entry)) return ["$: must be an object"];
  const errs: string[] = [];
  const { name, version, description, remotes, packages, _meta } = entry;
  if (typeof name !== "string" || name.length > 200 || !NAME_RE.test(name)) errs.push("$.name: must be a server.json name");
  else if (name.startsWith(`${NAMESPACE}/`)) errs.push(`$.name: ${NAMESPACE}/* is reserved for the hub's skill servers`);
  if (typeof version !== "string" || version === "") errs.push("$.version: required");
  if (typeof description !== "string") errs.push("$.description: required");
  if (packages !== undefined) errs.push("$.packages: listed servers are remote only (packages can carry credentials)");
  if (isObject(_meta) && ORIGIN in _meta) errs.push(`$._meta: "${ORIGIN}" is set by the hub`);
  if (!Array.isArray(remotes) || remotes.length === 0) errs.push("$.remotes: at least one remote is required");
  else {
    remotes.forEach((r, i) => {
      const at = `$.remotes[${i}]`;
      const url = isObject(r) && typeof r.url === "string" ? parseUrl(r.url) : null;
      if (url?.protocol !== "https:") errs.push(`${at}.url: must be an https URL`);
      if (isObject(r)) errs.push(...inputErrors(r.headers, `${at}.headers`), ...inputErrors(r.variables, `${at}.variables`));
    });
  }
  return [...errs, ...urlErrors(entry, "$")];
}

// Company mode: valid entries, first of each name, sorted by name, each marked listed. Public mode: always [].
// The bundled file. Tests replace `config.entries`: a bundled JSON module cannot be mocked in the workers pool.
export const config: { entries: unknown[] } = { entries: bundled };

// Checked once per entries array (per isolate for the bundled file), so a dropped entry is logged once.
const checked = new WeakMap<unknown[], ListedServer[]>();

export function listedServers(env: Env, entries: unknown[] = config.entries): ListedServer[] {
  if (!isCompany(env)) return [];
  const hit = checked.get(entries);
  if (hit) return hit;
  const seen = new Set<string>();
  const out: ListedServer[] = [];
  entries.forEach((entry, i) => {
    const errs = listedErrors(entry);
    const name = (entry as ListedServer).name;
    if (errs.length === 0 && seen.has(name)) errs.push("$.name: duplicate");
    // Paths and fixed reasons only: never a value from the file.
    if (errs.length) return console.log(`config/servers.json[${i}] not listed: ${errs.join("; ")}`);
    seen.add(name);
    const { _meta, ...rest } = entry as ListedServer;
    out.push({ ...rest, _meta: { ...(isObject(_meta) ? _meta : {}), [ORIGIN]: { listed: true } } } as ListedServer);
  });
  out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  checked.set(entries, out);
  return out;
}

// Prefix for registry KV keys: the mode, and in company mode a digest of what is listed, so a public body never serves
// listed servers (or the other way round) and a deploy that changes config/servers.json starts fresh entries.
export async function listedCacheScope(env: Env): Promise<string> {
  if (!isCompany(env)) return "public";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(listedServers(env))));
  return `company:${[...new Uint8Array(digest).slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}
