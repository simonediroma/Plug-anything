// /admin/stats → private dashboard, four tabs (data sources in sources.ts), ported from claudeghostwriter.com edge/admin.js:
//   web      Cloudflare Web Analytics (real visitors)    traffic  Cloudflare zone traffic (all requests)
//   search   Google Search Console                       agents   request log + MCP (Analytics Engine, log.ts)
// HTTP Basic auth (any username, password = ADMIN_PASSWORD secret; 10 failures/min/IP). Server-rendered HTML, no JS.
// Query string: ?tab=web|traffic|search|agents&from=YYYY-MM-DD&to=YYYY-MM-DD&gran=day|week|month
// (default: the last 28 days up to today, daily; at most 16 months back).
import { AppError, errorResponse } from "../lib/errors";
import { escapeHtml } from "../site/html";
import { handleGoogle, oauthConfigured } from "./google";
import * as sources from "./sources";
import type { AdminEnv, Range, Row } from "./sources";

const TABS = { agents: "Agents & MCP", web: "Web visitors", traffic: "Cloudflare traffic", search: "Search Console" } as const;
type Tab = keyof typeof TABS;
const HEADERS = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "Content-Type": "text/html; charset=utf-8",
};
const MAX_AUTH_FAILURES_PER_MINUTE = 10;

export async function statsHandler(req: Request, env: AdminEnv): Promise<Response> {
  const denied = await checkAuth(req, env);
  if (denied) return denied;
  const url = new URL(req.url);
  const range = parseRange(url.searchParams, url.host);
  if (url.pathname.startsWith("/admin/google/")) return handleGoogle(req, url, env, (b) => page(url.host, "search", range, b));
  const t = url.searchParams.get("tab");
  const tab: Tab = t && t in TABS ? (t as Tab) : "agents";
  let body: string;
  if (tab === "search" && !env.GSC_REFRESH_TOKEN) {
    body = oauthConfigured(env)
      ? `<section><h2>Connect your Google account</h2><p>Read-only access to Search Console, asked once.</p>
<p><a class="btn" href="/admin/google/connect">Connect Google account</a></p></section>`
      : `<p class="warn">Set the GSC_OAUTH_CLIENT_ID and GSC_OAUTH_CLIENT_SECRET secrets, then come back here to connect your Google account.</p>`;
  } else if (tab !== "search" && (!env.CF_ACCOUNT_ID || !env.CF_ANALYTICS_TOKEN)) {
    body = `<p class="warn">Set the CF_ACCOUNT_ID and CF_ANALYTICS_TOKEN secrets to read the data.</p>`;
  } else {
    try {
      const d = await sources[tab](env, range);
      body = `<div class="tiles">${d.tiles.map(([l, v, alert]) => tile(l, v, alert)).join("")}</div>` +
        d.sections.map(([title, rows, cols, bar, note]) => section(title,
          title.startsWith("Trend") ? charts(rows, cols) + `<details><summary>Table</summary>${table(rows, cols, bar)}</details>` : table(rows, cols, bar), note)).join("");
    } catch (e) {
      body = `<p class="warn">${esc((e as Error).message)}</p>` +
        (tab === "search" && oauthConfigured(env) ? `<p><a class="btn" href="/admin/google/connect">Reconnect Google account</a></p>` : "");
    }
  }
  return new Response(page(url.host, tab, range, body), { headers: HEADERS });
}

// null = authorized; otherwise the error response. Errors keep the central JSON shape.
async function checkAuth(req: Request, env: AdminEnv): Promise<Response | null> {
  if (!env.ADMIN_PASSWORD) return errorResponse("admin_disabled", "Admin disabled: set the ADMIN_PASSWORD secret", 503);
  const key = `rl:admin-auth:${req.headers.get("cf-connecting-ip") ?? "unknown"}:${Math.floor(Date.now() / 60_000)}`;
  const failures = Number((await env.CACHE.get(key)) ?? 0);
  if (failures >= MAX_AUTH_FAILURES_PER_MINUTE) throw new AppError("rate_limited", "Too many requests, retry in a minute", 429);
  if (await authorized(req, env.ADMIN_PASSWORD)) return null;
  await env.CACHE.put(key, String(failures + 1), { expirationTtl: 120 });
  const res = errorResponse("unauthorized", "Authentication required", 401);
  res.headers.set("WWW-Authenticate", 'Basic realm="admin", charset="UTF-8"');
  res.headers.set("Cache-Control", "no-store");
  return res;
}

async function authorized(req: Request, password: string): Promise<boolean> {
  const m = /^Basic\s+(.+)$/i.exec(req.headers.get("authorization") ?? "");
  if (!m) return false;
  let given: string;
  try {
    given = new TextDecoder().decode(Uint8Array.from(atob(m[1]!), (c) => c.charCodeAt(0))).split(":").slice(1).join(":");
  } catch {
    return false;
  }
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([given, password].map((s) => crypto.subtle.digest("SHA-256", enc.encode(s))));
  return crypto.subtle.timingSafeEqual(a!, b!);
}

const GRANS = { day: "Daily", week: "Weekly", month: "Monthly" } as const;
const DAY = 864e5;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

function parseRange(p: URLSearchParams, host: string): Range {
  const ok = (s: string | null): s is string => /^\d{4}-\d{2}-\d{2}$/.test(s ?? "") && !isNaN(new Date(s + "T00:00:00Z").getTime());
  const today = ymd(new Date()), min = ymd(new Date(Date.now() - 486 * DAY));
  let to = ok(p.get("to")) ? p.get("to")! : today;
  let from = ok(p.get("from")) ? p.get("from")! : ymd(new Date(new Date(to + "T00:00:00Z").getTime() - 27 * DAY));
  if (to > today) to = today;
  if (from < min) from = min;
  if (from > to) [from, to] = [to, from];
  const g = p.get("gran");
  return { from, to, gran: g && g in GRANS ? (g as Range["gran"]) : "day", host };
}

function presets(r: Range, tab: Tab): string {
  const today = ymd(new Date());
  const ago = (n: number) => ymd(new Date(Date.now() - (n - 1) * DAY));
  const list: [string, string][] = [["7d", ago(7)], ["28d", ago(28)], ["90d", ago(90)], ["6m", ago(182)], ["12m", ago(365)]];
  return list.map(([l, from]) => r.from === from && r.to === today ? `<b>${l}</b>`
    : `<a href="${esc(qs({ tab, from, to: today, gran: r.gran }))}">${l}</a>`).join(" · ");
}
const qs = (o: Record<string, string>) => "?" + new URLSearchParams(o).toString();

const esc = (s: unknown) => escapeHtml(String(s ?? ""));
const num = (n: unknown) => Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
const isNum = (v: unknown) => typeof v === "number" || /^\d+(\.\d+)?$/.test(String(v));
const show = (v: unknown) => (isNum(v) ? num(v) : esc(v));
const tile = (label: string, v: unknown, alert = false) => `<div class="tile${alert ? " alert" : ""}"><span>${esc(label)}</span><b>${show(v)}</b></div>`;
const section = (title: string, inner: string, note = "") => `<section><h2>${esc(title)}${note ? ` <small class="mut">${esc(note)}</small>` : ""}</h2>${inner}</section>`;

const val = (v: unknown) => { const n = parseFloat(String(v).replace(/,/g, "")); return Number.isFinite(n) ? n : null; };
const compact = (n: number) => (n >= 1e6 ? +(n / 1e6).toFixed(1) + "M" : n >= 1e4 ? +(n / 1e3).toFixed(1) + "K" : num(n));

function ticks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const raw = max / 3, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((x) => x >= raw)!;
  const out = [];
  for (let t = 0; t < max + step * 0.999; t += step) out.push(+t.toFixed(10));
  return out;
}

// Trend → small multiples: one single-series line chart per metric (never two y-axes).
function charts(rows: Row[], cols: string[]): string {
  if (!rows.length) return `<p class="empty">No data</p>`;
  const [x, ...metrics] = cols;
  return `<div class="charts">${metrics.map((m) => chart(rows, x!, m)).join("")}</div>`;
}

function chart(rows: Row[], x: string, m: string): string {
  const W = 340, H = 150, L = 44, R = 12, T = 10, B = 22, pw = W - L - R, ph = H - T - B;
  const vs = rows.map((r) => val(r[m]));
  const pct = rows.some((r) => /%$/.test(String(r[m])));
  const tk = ticks(Math.max(0, ...vs.filter((v): v is number => v !== null)));
  const top = tk.at(-1)!, n = rows.length;
  const X = (i: number) => L + (n === 1 ? pw / 2 : (i / (n - 1)) * pw), Y = (v: number) => T + ph - (v / top) * ph;
  const fmt = (v: number | null) => (v === null ? "—" : pct ? v.toFixed(1) + "%" : num(v));
  let d = "", pen = false;
  vs.forEach((v, i) => { if (v === null) { pen = false; return; } d += `${pen ? "L" : "M"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`; pen = true; });
  const grid = tk.map((t) => `<line class="g" x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}"/>` +
    `<text class="ax" x="${L - 6}" y="${Y(t) + 4}" text-anchor="end">${pct ? t + "%" : compact(t)}</text>`).join("");
  const xl = [...new Set([0, Math.floor((n - 1) / 2), n - 1])].map((i) =>
    `<text class="ax" x="${X(i)}" y="${H - 6}" text-anchor="${n === 1 ? "middle" : i === 0 ? "start" : i === n - 1 ? "end" : "middle"}">${esc(String(rows[i]![x]).slice(0, 10))}</text>`).join("");
  const last = vs.map((v, i) => [v, i] as const).filter(([v]) => v !== null).at(-1);
  const slot = n === 1 ? pw : pw / (n - 1);
  const hover = rows.map((r, i) => `<g class="h"><rect x="${(X(i) - slot / 2).toFixed(1)}" y="${T}" width="${slot.toFixed(1)}" height="${ph}"/>` +
    `<line x1="${X(i)}" x2="${X(i)}" y1="${T}" y2="${T + ph}"/>` + (vs[i] === null ? "" : `<circle cx="${X(i)}" cy="${Y(vs[i]!)}" r="4"/>`) +
    `<title>${esc(r[x])} · ${esc(m)}: ${fmt(vs[i]!)}</title></g>`).join("");
  const total = pct || m === "position" ? "" : ` <b>${num(vs.reduce((a: number, v) => a + (v || 0), 0))}</b>`;
  return `<figure class="chart"><figcaption>${esc(m.replace(/_/g, " "))}${total}${m === "position" ? ' <small class="mut">lower is better</small>' : ""}</figcaption>
<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(m)} by ${esc(x)}">${grid}${xl}
<path class="ln" d="${d}"/>${last ? `<circle class="end" cx="${X(last[1])}" cy="${Y(last[0]!)}" r="4"/>` : ""}${hover}</svg></figure>`;
}

// Table with an inline bar on the `bar` column.
function table(rows: Row[], cols: string[], bar: string): string {
  if (!rows.length) return `<p class="empty">No data</p>`;
  const max = Math.max(...rows.map((r) => Number(r[bar]) || 0), 1);
  const cell = (r: Row, c: string) => {
    const v = r[c];
    if (v === null || v === undefined) return `<td class="n mut">—</td>`;
    if (c === bar) return `<td class="n"><span class="bar" style="width:${Math.round(((Number(v) || 0) / max) * 100)}%"></span>${num(v)}</td>`;
    if (isNum(v) || /^\d+(\.\d+)?%$/.test(String(v))) return `<td class="n">${show(v)}</td>`;
    return `<td>${esc(v) || "<i>—</i>"}</td>`;
  };
  return `<table><thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join("")}</tr></thead><tbody>` +
    rows.map((r) => `<tr>${cols.map((c) => cell(r, c)).join("")}</tr>`).join("") + `</tbody></table>`;
}

function page(host: string, tab: Tab, r: Range, body: string): string {
  const nav = (Object.entries(TABS) as [Tab, string][]).map(([k, l]) => k === tab ? `<b>${l}</b>`
    : `<a href="${esc(qs({ tab: k, from: r.from, to: r.to, gran: r.gran }))}">${l}</a>`).join("");
  const form = `<form method="get" action="/admin/stats"><input type="hidden" name="tab" value="${tab}">
<label>From <input type="date" name="from" value="${r.from}" max="${ymd(new Date())}"></label>
<label>To <input type="date" name="to" value="${r.to}" max="${ymd(new Date())}"></label>
<label>Points <select name="gran">${Object.entries(GRANS).map(([k, l]) => `<option value="${k}"${k === r.gran ? " selected" : ""}>${l}</option>`).join("")}</select></label>
<button>Apply</button><span class="mut">${presets(r, tab)}</span></form>`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${TABS[tab]} — Admin — ${esc(host)}</title><style>
:root{color-scheme:light dark;--fg:#1d1d1f;--mut:#6e6e73;--bg:#fafaf9;--card:#fff;--line:#e5e5e3;--acc:#5b6cff;--bad:#d4380d;--series:#257de0}
@media(prefers-color-scheme:dark){:root{--fg:#ececec;--mut:#9a9a9f;--bg:#161617;--card:#1f1f21;--line:#2e2e31;--acc:#8b97ff;--bad:#ff7a45;--series:#338ced}}
*{box-sizing:border-box}body{margin:0;font:14px/1.45 system-ui,sans-serif;color:var(--fg);background:var(--bg)}
main{max-width:1100px;margin:0 auto;padding:24px 16px 64px}header{display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:8px}
h1{font-size:20px;margin:0}h2{font-size:15px;margin:0 0 10px}a{color:var(--acc)}.mut{color:var(--mut)}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:20px 0}
.tile{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px 14px}.tile span{display:block;color:var(--mut);font-size:12px}
.tile b{font-size:24px;font-variant-numeric:tabular-nums}.tile.alert b{color:var(--bad)}
section{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px;margin-top:16px;overflow-x:auto}
table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:5px 8px;border-bottom:1px solid var(--line);white-space:nowrap}
th{color:var(--mut);font-weight:500;font-size:12px}td.n{text-align:right;font-variant-numeric:tabular-nums;position:relative;min-width:110px}
.bar{position:absolute;left:0;top:4px;bottom:4px;background:var(--acc);opacity:.15;border-radius:3px}
form{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:14px;font-size:13px}
input,select,button{font:inherit;color:inherit;background:var(--card);border:1px solid var(--line);border-radius:6px;padding:4px 8px}
button,.btn{background:var(--acc);border:1px solid var(--acc);color:#fff;cursor:pointer;border-radius:6px;padding:6px 12px;text-decoration:none}
textarea{width:100%;font:13px ui-monospace,monospace}
.empty{color:var(--mut);margin:0}
.charts{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:8px 20px}
.chart{margin:0}.chart figcaption{font-size:12px;color:var(--mut);margin:4px 0}.chart figcaption b{color:var(--fg);font-size:14px;margin-left:4px}
.chart svg{width:100%;height:auto;display:block;overflow:visible}
.chart .g{stroke:var(--line);stroke-width:1}.chart .ax{fill:var(--mut);font-size:10px;font-variant-numeric:tabular-nums}
.chart .ln{fill:none;stroke:var(--series);stroke-width:2;stroke-linejoin:round;stroke-linecap:round}
.chart .end,.chart .h circle{fill:var(--series);stroke:var(--card);stroke-width:2}
.chart .h rect{fill:transparent}.chart .h line{stroke:var(--mut);stroke-width:1;opacity:0}.chart .h circle{opacity:0}
.chart .h:hover line,.chart .h:hover circle{opacity:1}
details{margin-top:10px}summary{cursor:pointer;color:var(--mut);font-size:12px}.warn{color:var(--bad)}h2 small{font-weight:400;font-size:12px}
nav{display:flex;gap:4px;flex-wrap:wrap;margin-top:16px}nav a,nav b{padding:6px 12px;border-radius:8px;text-decoration:none}
nav b{background:var(--card);border:1px solid var(--line)}
</style></head><body><main><header><h1>${esc(host)} — admin</h1><span class="mut">${r.from} → ${r.to}</span></header><nav>${nav}</nav>${form}${body}</main></body></html>`;
}
