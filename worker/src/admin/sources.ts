// Data sources of the admin dashboard (dashboard.ts), ported from claudeghostwriter.com edge/admin-sources.js.
// Each gets the range r and returns { tiles, sections }: tiles = [label, value, alert?],
// sections = [title, rows, cols, barColumn, note?].
//   agents   Workers Analytics Engine (admin/log.ts; SQL API; ~3 months retention)
//   web      Cloudflare Web Analytics (RUM, real browsers): ≤ ~13 weeks per query (chunked), ~6 months retention
//   traffic  Cloudflare zone HTTP traffic (all requests, bots included); top lists: last 7 days at most (Free plan)
//   search   Google Search Console (OAuth refresh token, google.ts)
// Every trend is filled day by day (missing days = 0, days before the source's first data = null), then bucketed.
import { userToken } from "./google";
import { isMonitor } from "./log";

export type Range = { from: string; to: string; gran: "day" | "week" | "month"; host: string };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>;
export type Section = [title: string, rows: Row[], cols: string[], bar: string, note?: string];
export type Tile = [label: string, value: unknown, alert?: boolean];
export type Data = { tiles: Tile[]; sections: Section[] };
export type AdminEnv = Env & {
  ADMIN_PASSWORD?: string;
  CF_ACCOUNT_ID?: string;
  CF_ANALYTICS_TOKEN?: string;
  GSC_OAUTH_CLIENT_ID?: string;
  GSC_OAUTH_CLIENT_SECRET?: string;
  GSC_REFRESH_TOKEN?: string;
};

const CF = "https://api.cloudflare.com/client/v4";
const DATASET = "plug_anything_activity"; // wrangler.toml [[analytics_engine_datasets]]
const DAY = 864e5;

// ---------- Dates and trends ----------

const d0 = (s: string) => new Date(s + "T00:00:00Z");
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const iso = (d: Date) => d.toISOString().replace(/\.\d+Z$/, "Z");
const nextDay = (s: string) => ymd(new Date(d0(s).getTime() + DAY));
const days = (r: Range) => Math.round((d0(r.to).getTime() - d0(r.from).getTime()) / DAY) + 1;

function bucket(day: string, gran: Range["gran"]): string {
  if (gran === "month") return day.slice(0, 7);
  if (gran === "week") {
    const d = d0(day);
    return ymd(new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY));
  }
  return day;
}
const label = { day: "day", week: "week (from Monday)", month: "month" } as const;

function trend(rows: Row[], r: Range, sum: string[], derive: (x: Row) => Row = (x) => x): Row[] {
  const by = new Map<string, Row>();
  for (let t = d0(r.from).getTime(); t <= d0(r.to).getTime(); t += DAY) {
    const k = bucket(ymd(new Date(t)), r.gran);
    if (!by.has(k)) by.set(k, Object.fromEntries([[label[r.gran], k], ...sum.map((m) => [m, 0])]));
  }
  for (const row of rows) {
    const b = by.get(bucket(String(row.day).slice(0, 10), r.gran));
    if (b) for (const m of sum) b[m] += Number(row[m]) || 0;
  }
  // Buckets before the source's first day of data are "no data" (null), not zero: charts leave a gap.
  const first = rows.map((x) => String(x.day).slice(0, 10)).sort()[0];
  const start = first ? bucket(first, r.gran) : null;
  return [...by.values()].map((b) => {
    if (start && b[label[r.gran]] < start) for (const m of sum) b[m] = null;
    return derive(b);
  });
}
const trendTitle = (r: Range) => `Trend (${r.gran === "day" ? "daily" : r.gran === "week" ? "weekly" : "monthly"})`;
const num0 = (n: unknown) => Number(n || 0).toLocaleString("en-US");

// ---------- Agents & MCP (Analytics Engine) ----------

// A real MCP call: a tool (not a probe), a skill or a resource read.
const USE = /^(tools\/call:(?!_)|resources\/read:|skills\/get:)/;
const isUse = (calls: unknown) => String(calls).split(" ").some((c) => USE.test(c));
const usage = (calls: unknown) => String(calls).split(" ").filter((c) => USE.test(c)).join(" ");

export async function agents(env: AdminEnv, r: Range): Promise<Data> {
  // r.from/r.to are validated YYYY-MM-DD; the host is stripped of quotes.
  const where = `timestamp >= toDateTime('${r.from} 00:00:00') AND timestamp < toDateTime('${nextDay(r.to)} 00:00:00') ` +
    `AND blob1 = '${r.host.replace(/'/g, "")}'`;
  const q = (select: string, extra = "", group = "", order = "hits DESC", limit = 30) =>
    sql(env, `SELECT ${select}, SUM(_sample_interval) AS hits FROM ${DATASET} WHERE ${where} ${extra} ` +
      `${group ? "GROUP BY " + group : ""} ORDER BY ${order} LIMIT ${limit}`);
  const avg = "ROUND(SUM(double4 * _sample_interval) / SUM(_sample_interval)) AS avg_ms";
  const errs = "SUM(double5 * _sample_interval) AS errors";
  const kinds = `SUM(IF(blob2 = 'human', _sample_interval, 0)) AS browser_like, SUM(IF(blob2 = 'agent', _sample_interval, 0)) AS agents, ` +
    `SUM(IF(blob2 = 'crawler', _sample_interval, 0)) AS crawlers, SUM(IF(blob2 = 'monitor', _sample_interval, 0)) AS monitors, ` +
    `SUM(IF(blob5 = 'mcp', _sample_interval, 0)) AS mcp, SUM(IF(blob5 = 'mcp', double5 * _sample_interval, 0.0)) AS mcp_errors`;
  const [totals, daily, mcpRows, clients, tools, who, sources, reads, skillRows] = await Promise.all([
    q(kinds, "", "", "hits DESC", 1),
    q(`toStartOfInterval(timestamp, INTERVAL '1' DAY) AS day, ${kinds}`, "", "day", "day ASC", 500),
    q("toStartOfInterval(timestamp, INTERVAL '1' DAY) AS day, blob2 AS kind, blob3 AS agent, blob13 AS client, blob7 AS calls",
      "AND blob5 = 'mcp'", "day, kind, agent, client, calls", "hits DESC", 10000),
    q(`blob13 AS client, ${errs}, ${avg}`, "AND blob5 = 'mcp' AND blob13 != ''", "client", "hits DESC", 60),
    q(`blob7 AS calls, ${errs}, ${avg}`, "AND blob5 = 'mcp' AND blob7 LIKE 'tools/call%'", "calls"),
    q("blob2 AS kind, blob3 AS agent, blob4 AS operator", "", "kind, agent, operator"),
    q("blob12 AS src, blob2 AS kind", "AND blob12 != ''", "src, kind"),
    q("blob5 AS resource, blob7 AS detail", "AND blob2 NOT IN ('human', 'monitor') AND blob5 IN ('instruction', 'catalog', 'llms', 'markdown', 'search')", "resource, detail"),
    q("blob5 AS resource, blob7 AS detail", "AND blob2 != 'monitor' AND (blob5 = 'instruction' OR (blob5 = 'mcp' AND (blob7 LIKE '%resources/read:%' OR blob7 LIKE '%skills/get:%' OR blob7 LIKE '%tools/call:fetch:%')))",
      "resource, detail", "hits DESC", 1000),
  ]);
  const monitor = (x: Row) => x.kind === "monitor" || isMonitor(String(x.client ?? ""));
  const useDay: Record<string, number> = {}, useBy: Record<string, number> = {};
  let use = 0, monitorMcp = 0;
  for (const x of mcpRows) {
    const n = Number(x.hits) || 0, day = String(x.day).slice(0, 10);
    if (monitor(x)) { monitorMcp += n; continue; }
    if (!isUse(x.calls)) continue;
    use += n;
    useDay[day] = (useDay[day] ?? 0) + n;
    const k = `${x.client || "(no clientInfo)"}\t${x.agent}\t${usage(x.calls)}`;
    useBy[k] = (useBy[k] ?? 0) + n;
  }
  const dailyRows = daily.map((d) => ({ ...d, mcp_real_use: useDay[String(d.day).slice(0, 10)] ?? 0 }));
  const useRows = Object.entries(useBy).map(([k, hits]) => { const [client, agent, calls] = k.split("\t"); return { client, agent, calls, hits }; })
    .sort((a, b) => b.hits - a.hits).slice(0, 40);
  const t = totals[0] ?? {};
  const metrics = ["hits", "browser_like", "agents", "crawlers", "monitors", "mcp", "mcp_real_use", "mcp_errors"];
  return {
    tiles: [["Requests", t.hits], ["Agents", t.agents], ["Monitors", Number(t.monitors || 0)], ["MCP requests", t.mcp],
      ["MCP real use", use], ["MCP errors", t.mcp_errors, Number(t.mcp_errors) > 0], ["Browser-like (unverified)", t.browser_like]],
    sections: [
      [trendTitle(r), trend(dailyRows, r, metrics), [label[r.gran], ...metrics], "hits",
        "browser_like = Mozilla user agents, bots included: people are in the Web tab; static files, /health and /admin not logged"],
      ["MCP real use", useRows, ["client", "agent", "calls", "hits"], "hits",
        `tools and skills actually read, monitors excluded — ${num0(monitorMcp)} MCP requests from monitors in the period`],
      ["Skills requested (web + MCP)", skills(skillRows), ["skill", "web", "mcp_fetch", "mcp_skill", "mcp_resource", "hits"], "hits", "monitors excluded"],
      ["MCP clients", clients.map((c) => ({ ...c, type: isMonitor(String(c.client)) ? "monitor" : "client" })), ["client", "type", "hits", "errors", "avg_ms"], "hits",
        "clientInfo is sent only with initialize"],
      ["MCP tools", tools, ["calls", "hits", "errors", "avg_ms"], "hits"],
      ["Who arrives", who, ["kind", "agent", "operator", "hits"], "hits"],
      ["Where they come from", sources, ["src", "kind", "hits"], "hits"],
      ["What agents read", reads, ["resource", "detail", "hits"], "hits", "monitors excluded"],
    ],
  };
}

// Skill requests per skill across channels: web page (and .md twin), hub fetch, skills/get, resources/read.
// Ids by channel: skill pages and MCP use the skill id; /.well-known/agent-skills/<name> uses the name.
export function skills(rows: Row[]): Row[] {
  const by: Record<string, Row> = {};
  const add = (name: string, col: string, n: number) => {
    const r = (by[name] ??= { skill: name, web: 0, mcp_fetch: 0, mcp_skill: 0, mcp_resource: 0, hits: 0 });
    r[col] += n;
    r.hits += n;
  };
  for (const { resource, detail, hits } of rows) {
    const n = Number(hits) || 0;
    if (resource === "instruction") { add(detail || "(index)", "web", n); continue; }
    for (const c of String(detail).split(" ")) {
      let m: RegExpExecArray | null;
      // M18: successful loads only (`#ok`); rows logged before M18 carry no outcome and still count.
      if (/#(err|none)$|:invalid(#|$)/.test(c)) continue;
      if ((m = /^tools\/call:fetch:([^#]+)/.exec(c))) add(m[1]!, "mcp_fetch", n);
      else if ((m = /^skills\/get:([^#]+)/.exec(c))) add(m[1]!, "mcp_skill", n);
      else if ((m = /^resources\/read:(.+?)\/(references|scripts|assets|evals)\//.exec(c))) add(m[1]!, "mcp_resource", n);
    }
  }
  return Object.values(by).sort((a, b) => b.hits - a.hits);
}

async function sql(env: AdminEnv, query: string): Promise<Row[]> {
  const res = await fetch(`${CF}/accounts/${env.CF_ACCOUNT_ID}/analytics_engine/sql`,
    { method: "POST", body: query, headers: { Authorization: `Bearer ${env.CF_ANALYTICS_TOKEN}` } });
  if (!res.ok) throw new Error(`Analytics Engine HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return ((await res.json()) as { data?: Row[] }).data ?? [];
}

// ---------- Cloudflare GraphQL ----------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function gql(env: AdminEnv, query: string): Promise<any> {
  const res = await fetch(`${CF}/graphql`, {
    method: "POST", body: JSON.stringify({ query }),
    headers: { Authorization: `Bearer ${env.CF_ANALYTICS_TOKEN}`, "Content-Type": "application/json" },
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d = (await res.json().catch(() => ({}))) as any;
  if (!res.ok || d.errors?.length) throw new Error(`Cloudflare GraphQL: ${d.errors?.map((e: { message: string }) => e.message).join("; ") || "HTTP " + res.status}`);
  return d.data.viewer;
}

function chunks(r: Range, n: number): { from: string; to: string }[] {
  const out = [];
  for (let t = d0(r.from).getTime(); t <= d0(r.to).getTime(); t += n * DAY) {
    out.push({ from: ymd(new Date(t)), to: ymd(new Date(Math.min(t + (n - 1) * DAY, d0(r.to).getTime()))) });
  }
  return out;
}

// Web Analytics (RUM): page views and visits from real browsers.
export async function web(env: AdminEnv, r: Range): Promise<Data> {
  const siteTag = String(env.CF_WEB_ANALYTICS_SITE_TAG);
  if (!siteTag) throw new Error("Enable Cloudflare Web Analytics for pluganything.com, then set CF_WEB_ANALYTICS_SITE_TAG and CF_WEB_ANALYTICS_TOKEN in wrangler.toml.");
  const oldest = ymd(new Date(Date.now() - 182 * DAY));
  const q = { ...r, from: r.from < oldest ? oldest : r.from };
  const clipped = r.from < oldest ? `Web Analytics keeps 6 months: data from ${oldest}` : "";
  const parts = q.from > q.to ? [] : await Promise.all(chunks(q, 90).map(async (c) => {
    const f = `{siteTag:"${siteTag}",datetime_geq:"${c.from}T00:00:00Z",datetime_lt:"${nextDay(c.to)}T00:00:00Z",bot:0}`;
    const g = (dims: string, limit = 100, order = "count_DESC") =>
      `rumPageloadEventsAdaptiveGroups(limit:${limit},filter:${f},orderBy:[${order}]){count sum{visits} dimensions{${dims}}}`;
    const v = await gql(env, `{viewer{accounts(filter:{accountTag:"${env.CF_ACCOUNT_ID}"}){
      daily:${g("date", 100, "date_ASC")} pages:${g("requestPath")} referers:${g("refererHost")}
      countries:${g("countryName")} devices:${g("deviceType", 10)} browsers:${g("userAgentBrowser", 30)}}}}`);
    return v.accounts[0];
  }));
  const merge = (name: string, key: string, top = 30) => {
    const by = new Map<string, Row>();
    for (const p of parts) for (const x of p[name]) {
      const k = x.dimensions[key] ?? "";
      const o = by.get(k) ?? { [key]: k, pageviews: 0, visits: 0 };
      o.pageviews += x.count;
      o.visits += x.sum.visits;
      by.set(k, o);
    }
    return [...by.values()].sort((a, b) => b.pageviews - a.pageviews).slice(0, top);
  };
  const daily: Row[] = parts.flatMap((p) => p.daily.map((x: Row) => ({ day: x.dimensions.date, pageviews: x.count, visits: x.sum.visits })));
  const pv = daily.reduce((n, x) => n + x.pageviews, 0), vi = daily.reduce((n, x) => n + x.visits, 0);
  const rename = (rows: Row[], key: string, name: string) => rows.map(({ [key]: k, ...m }) => ({ [name]: k || "(direct / none)", ...m }));
  const cols = (n: string) => [n, "pageviews", "visits"];
  return {
    tiles: [["Page views", pv], ["Visits", vi], ["Pages per visit", vi ? (pv / vi).toFixed(2) : "0"]],
    sections: [
      [trendTitle(r), trend(daily, r, ["pageviews", "visits"]), cols(label[r.gran]), "pageviews", clipped],
      ["Top pages", rename(merge("pages", "requestPath"), "requestPath", "page"), cols("page"), "pageviews"],
      ["Referrers", rename(merge("referers", "refererHost"), "refererHost", "referrer"), cols("referrer"), "visits"],
      ["Countries", rename(merge("countries", "countryName"), "countryName", "country"), cols("country"), "visits"],
      ["Devices", rename(merge("devices", "deviceType", 10), "deviceType", "device"), cols("device"), "visits"],
      ["Browsers", rename(merge("browsers", "userAgentBrowser", 15), "userAgentBrowser", "browser"), cols("browser"), "visits"],
    ],
  };
}

// Zone HTTP traffic: every request through Cloudflare (people, bots, agents, assets).
export async function traffic(env: AdminEnv, r: Range): Promise<Data> {
  const zone = `zones(filter:{zoneTag:"${env.CF_ZONE_ID}"})`;
  const v = await gql(env, `{viewer{${zone}{
    daily:httpRequests1dGroups(limit:1000,filter:{date_geq:"${r.from}",date_leq:"${r.to}"},orderBy:[date_ASC]){dimensions{date}
      sum{requests pageViews cachedRequests threats bytes countryMap{clientCountryName requests} responseStatusMap{edgeResponseStatus requests}} uniq{uniques}}}}}`);
  const z = v.zones[0];
  const sum: Record<string, number> = { requests: 0, pageViews: 0, cachedRequests: 0, threats: 0, bytes: 0 };
  const countries: Record<string, number> = {}, statuses: Record<string, number> = {};
  const daily: Row[] = [];
  for (const d of z.daily) {
    for (const k in sum) sum[k]! += d.sum[k] || 0;
    for (const c of d.sum.countryMap) countries[c.clientCountryName] = (countries[c.clientCountryName] ?? 0) + c.requests;
    let errors = 0;
    for (const s of d.sum.responseStatusMap) {
      statuses[s.edgeResponseStatus] = (statuses[s.edgeResponseStatus] ?? 0) + s.requests;
      if (s.edgeResponseStatus >= 400) errors += s.requests;
    }
    daily.push({ day: d.dimensions.date, requests: d.sum.requests, page_views: d.sum.pageViews, errors_4xx_5xx: errors, threats: d.sum.threats, unique_ips: d.uniq.uniques });
  }
  const map = (o: Record<string, number>, k: string) => Object.entries(o).map(([key, requests]) => ({ [k]: key, requests })).sort((x, y) => y.requests - x.requests);
  const err = daily.reduce((n, x) => n + x.errors_4xx_5xx, 0);
  const metrics = ["requests", "page_views", "errors_4xx_5xx", "threats", "unique_ips"];

  // Top lists: adaptive groups, last 7 days of the range at most (Free plan). Their failure doesn't hide the rest.
  const end = new Date(d0(r.to).getTime() + DAY), start = new Date(Math.max(d0(r.from).getTime(), end.getTime() - 7 * DAY));
  const note = `${ymd(start)} → ${r.to}` + (days(r) > 7 ? " (last 7 days: Free plan limit)" : "");
  const af = `{datetime_geq:"${iso(start)}",datetime_lt:"${iso(end)}",requestSource:"eyeball"}`;
  const a = (dims: string, limit = 25) => `httpRequestsAdaptiveGroups(limit:${limit},filter:${af},orderBy:[count_DESC]){count dimensions{${dims}}}`;
  let tops: Section[] = [];
  let cacheTile: Tile = ["Cache hit (pages + files)", "—"];
  try {
    const t = (await gql(env, `{viewer{${zone}{paths:${a("clientRequestPath")} agents:${a("userAgent", 20)}
      cache:${a("cacheStatus edgeResponseContentTypeName", 200)}
      errors:httpRequestsAdaptiveGroups(limit:25,filter:{AND:[${af},{edgeResponseStatus_geq:400}]},orderBy:[count_DESC]){count dimensions{edgeResponseStatus clientRequestPath}}}}}`)).zones[0];
    const ad = (list: Row[], key: string, name: string) => list.map((x) => ({ [name]: x.dimensions[key] || "(none)", requests: x.count }));
    // Cache measured on what can be cached: GET pages and files. MCP/API JSON and empty responses are left out.
    const HIT = new Set(["hit", "revalidated", "updating", "stale"]);
    const byType: Record<string, Row> = {};
    for (const x of t.cache) {
      const type = x.dimensions.edgeResponseContentTypeName || "unknown", st = x.dimensions.cacheStatus;
      if (["json", "empty", "unknown"].includes(type)) continue;
      const o = (byType[type] ??= { type, hit: 0, miss_or_expired: 0, not_cached: 0, requests: 0 });
      o[HIT.has(st) ? "hit" : ["miss", "expired"].includes(st) ? "miss_or_expired" : "not_cached"] += x.count;
      o.requests += x.count;
    }
    const types = Object.values(byType).sort((x, y) => y.requests - x.requests);
    const all = types.reduce((n, x) => n + x.requests, 0), hits = types.reduce((n, x) => n + x.hit, 0);
    cacheTile = ["Cache hit (pages + files)", all ? Math.round((hits / all) * 100) + "%" : "0%"];
    tops = [
      ["Cache by content type", types.map((x) => ({ ...x, hit_rate: x.requests ? Math.round((x.hit / x.requests) * 100) + "%" : "—" })),
        ["type", "hit", "miss_or_expired", "not_cached", "hit_rate", "requests"], "requests", `${note}; MCP/API JSON excluded`],
      ["Top paths", ad(t.paths, "clientRequestPath", "path"), ["path", "requests"], "requests", note],
      ["Errors (4xx/5xx)", t.errors.map((x: Row) => ({ status: String(x.dimensions.edgeResponseStatus), path: x.dimensions.clientRequestPath, requests: x.count })),
        ["status", "path", "requests"], "requests", note],
      ["User agents", ad(t.agents, "userAgent", "user_agent").map((x) => ({ ...x, user_agent: String(x.user_agent).slice(0, 110) })), ["user_agent", "requests"], "requests", note],
    ];
  } catch (e) {
    tops = [["Top paths, errors, user agents", [], ["-"], "-", `${note} — ${(e as Error).message}`]];
  }
  return {
    tiles: [["Requests", sum.requests], ["Page views", sum.pageViews], cacheTile,
      ["4xx/5xx", err, err > 0], ["Threats", sum.threats, (sum.threats ?? 0) > 0], ["Data", ((sum.bytes ?? 0) / 1e9).toFixed(2) + " GB"]],
    sections: [
      [trendTitle(r), trend(daily, r, metrics), [label[r.gran], ...metrics], "requests", r.gran === "day" ? "" : "unique_ips: daily values added up"],
      ...tops,
      ["Countries", map(countries, "country").slice(0, 25), ["country", "requests"], "requests"],
      ["Status codes", map(statuses, "status"), ["status", "requests"], "requests"],
    ],
  };
}

// ---------- Google Search Console ----------

// Clicks, impressions, CTR, position. Data lags 2-3 days; max 16 months back.
export async function search(env: AdminEnv, r: Range): Promise<Data> {
  const token = await userToken(env);
  const site = String(env.GSC_SITE);
  const q = async (dimensions: string[], rowLimit = 25): Promise<Row[]> => {
    const res = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(site)}/searchAnalytics/query`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ startDate: r.from, endDate: r.to, dimensions, rowLimit, dataState: "all" }),
    });
    const d = (await res.json().catch(() => ({}))) as { rows?: Row[]; error?: { message?: string } };
    if (!res.ok) throw new Error(`Search Console: ${d.error?.message || "HTTP " + res.status}`);
    return d.rows ?? [];
  };
  const [total, daily, queries, pages, countries, devices] = await Promise.all([
    q([]), q(["date"], 1000), q(["query"], 50), q(["page"], 30), q(["country"], 20), q(["device"], 5)]);
  const fmt = (x: Row, name: string) => ({ [name]: x.keys?.[0] ?? "", clicks: x.clicks, impressions: x.impressions,
    ctr: (x.ctr * 100).toFixed(1) + "%", position: x.position.toFixed(1) });
  const cols = (name: string) => [name, "clicks", "impressions", "ctr", "position"];
  const t = total[0] ?? { clicks: 0, impressions: 0, ctr: 0, position: 0 };
  const days_ = daily.map((x) => ({ day: x.keys[0], clicks: x.clicks, impressions: x.impressions, pos_x_impr: x.position * x.impressions }));
  const tr = trend(days_, r, ["clicks", "impressions", "pos_x_impr"], ({ pos_x_impr, ...b }) => ({ ...b,
    ctr: b.impressions ? ((b.clicks / b.impressions) * 100).toFixed(1) + "%" : "—", position: b.impressions ? (pos_x_impr / b.impressions).toFixed(1) : "—" }));
  return {
    tiles: [["Clicks", t.clicks], ["Impressions", t.impressions], ["CTR", (t.ctr * 100).toFixed(1) + "%"], ["Avg position", t.position.toFixed(1)]],
    sections: [
      [trendTitle(r), tr, cols(label[r.gran]), "impressions", "includes fresh, not final data (last 2-3 days)"],
      ["Top queries", queries.map((x) => fmt(x, "query")).sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions), cols("query"), "impressions"],
      ["Top pages", pages.map((x) => fmt(x, "page")).map((x) => ({ ...x, page: String(x.page).startsWith(`https://${r.host}/`) ? String(x.page).slice(r.host.length + 8) : x.page })), cols("page"), "impressions"],
      ["Countries", countries.map((x) => fmt(x, "country")), cols("country"), "impressions"],
      ["Devices", devices.map((x) => fmt(x, "device")), cols("device"), "impressions"],
    ],
  };
}
