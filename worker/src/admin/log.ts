import { modelLabel, readModelArg } from "../catalog/scores";
import { ID_RE } from "../catalog/store";
import { MODEL_ARG } from "../site/extensions";

// Request log for the admin dashboard: who arrives (agent, crawler, monitor, browser) and what they read.
// Observation only: never blocks, never throws. Workers Analytics Engine, binding AGENT_LOG.
// No full IPs or personal data: the IP is cut to its /24 (IPv4) or /48 (IPv6) prefix, the user agent is reduced to an agent
// name, the referrer to its host, search text is dropped.
// Ported from claudeghostwriter.com edge/agents.js; same data point schema, so the dashboard queries are shared:
//   index1 agent · blob1 site · blob2 kind (agent|crawler|monitor|human) · blob3 agent · blob4 operator · blob5 resource
//   blob6 path · blob7 detail (skill id, or the MCP calls: space-separated `method[:target]#outcome`, outcome
//   ok|err|none per call, targets validated so they never hold a space or `#`, whole calls only, ` +N` when N were cut;
//   M18: `tools/call:search:model=<vendor/model@date>`; exports as `<skill id>/export/<format>` with the HTTP status) · blob8 method · blob9 country · blob10 signals · blob11 agent token id (M23, company mode; never the token)
//   blob12 src (?src= or ref:<host>) · blob13 MCP client "name/version" (from initialize; on later MCP requests carried
//   from the last initialize by the same IP prefix and user agent, KV, 24 h) · blob14 IP prefix (M18)
//   double1 1 · double2 HTTP status · double3 response bytes · double4 duration ms · double5 JSON-RPC errors (MCP)
//   double6 ASN (M18)
// M18 stop criterion (owner rule, PR #68): an outside agent is a distinct (blob13 client name, blob14 prefix) that calls
// `search` and then loads a skill (skills/get, resources/read, fetch, export), each `#ok`, within 24 h; the owner's own
// calls, known bots and CI are excluded at count time (COUNT_EXCLUDE_ASNS, COUNT_EXCLUDE_PREFIXES). Nothing counts here.

// [user agent regex, name, operator, kind]. "agent" acts for a user in real time; "crawler" indexes or trains.
const KNOWN: [RegExp, string, string, string][] = [
  [/Claude-User/i, "Claude-User", "Anthropic", "agent"],
  [/Claude-SearchBot/i, "Claude-SearchBot", "Anthropic", "crawler"],
  [/ClaudeBot/i, "ClaudeBot", "Anthropic", "crawler"],
  [/Claude-Code|claude-cli|ClaudeCode/i, "Claude-Code", "Anthropic", "agent"],
  [/ChatGPT-User/i, "ChatGPT-User", "OpenAI", "agent"],
  [/ChatGPT Agent|OpenAI-Operator|Operator\//i, "ChatGPT-Agent", "OpenAI", "agent"],
  [/OAI-SearchBot/i, "OAI-SearchBot", "OpenAI", "crawler"],
  [/GPTBot/i, "GPTBot", "OpenAI", "crawler"],
  [/Perplexity-User/i, "Perplexity-User", "Perplexity", "agent"],
  [/PerplexityBot/i, "PerplexityBot", "Perplexity", "crawler"],
  [/Google-Agent|Google-NotebookLM|Gemini/i, "Google-Agent", "Google", "agent"],
  [/Google-Extended|GoogleOther|Googlebot/i, "Googlebot", "Google", "crawler"],
  [/MistralAI-User/i, "MistralAI-User", "Mistral", "agent"],
  [/DuckAssistBot/i, "DuckAssistBot", "DuckDuckGo", "agent"],
  [/meta-externalagent|meta-externalfetcher|FacebookBot/i, "Meta-Agent", "Meta", "crawler"],
  [/Amazonbot|Novaact/i, "Amazonbot", "Amazon", "crawler"],
  [/Applebot/i, "Applebot", "Apple", "crawler"],
  [/bingbot|BingPreview/i, "Bingbot", "Microsoft", "crawler"],
  [/cohere-ai|cohere-training/i, "Cohere", "Cohere", "crawler"],
  [/Bytespider|TikTokSpider/i, "Bytespider", "ByteDance", "crawler"],
  [/CCBot/i, "CCBot", "Common Crawl", "crawler"],
  [/YouBot/i, "YouBot", "You.com", "crawler"],
  [/OpenClaw|openclaw/i, "OpenClaw", "OpenClaw", "agent"],
  [/Manus|Devin|Cursor|Windsurf|Cline|Goose|AutoGPT|LangChain|llama[-_ ]?index|CrewAI/i, "coding-agent", "other", "agent"],
  [/isitagentready|AgentReadiness/i, "AgentReadiness-Scanner", "Cloudflare", "crawler"],
  [/python-requests|python-httpx|aiohttp|node-fetch|undici|axios|Go-http-client|curl\/|Wget|okhttp|Deno\/|Bun\//i, "http-client", "unknown", "agent"],
  [/HeadlessChrome|Playwright|Puppeteer|PhantomJS|Selenium/i, "headless-browser", "unknown", "agent"],
];

const AGENT_PATHS = /^\/(\.well-known\/|llms\.txt$|mcp\/?$|mcp\/server-card$|ard\/|attestations\/|s\/.+\/mcp$|v0(\.1)?\/)/;

// Directories, health checks and probes that only test whether a server answers. Matched on User-Agent or MCP client name.
const MONITOR =
  /probe|prober|monitor|health|check|verif|crawler|spider|scanner|indexer|index\b|directory|catalog|census|audit|observatory|collector|watch|beat\b|beat\/|sentinel|histor\/|rank|liveness|uptime|glama|contextdog|sealkeeper|mcptry|bot\b|bot\//i;
export const isMonitor = (s: string): boolean => Boolean(s) && MONITOR.test(s) && !/claude|chatgpt|openai|gpt|gemini|perplexity|copilot\b/i.test(s);
const monitorName = (s: string) => (s.trim().split(/[\s/(;]+/)[0] || "monitor").replace(/[^\w.-]+/g, "-").slice(0, 40);

export type Who = { kind: string; agent: string; operator: string; signals: string; src: string };

export function classify(req: Request, url: URL): Who {
  const ua = req.headers.get("user-agent") ?? "";
  const signals: string[] = [];
  let agent = "human", operator = "", kind = "human";
  const hit = KNOWN.find(([re]) => re.test(ua));
  if (hit) {
    [, agent, operator, kind] = hit;
    signals.push("ua");
  } else if (isMonitor(ua)) {
    agent = monitorName(ua);
    operator = "unknown";
    kind = "monitor";
    signals.push("ua-monitor");
  }
  if (req.headers.get("signature-agent") || req.headers.get("signature-input")) signals.push("web-bot-auth");
  const cf = (req as { cf?: { verifiedBotCategory?: string } }).cf;
  if (cf?.verifiedBotCategory) signals.push("cf-verified:" + cf.verifiedBotCategory);
  if (/text\/markdown/i.test(req.headers.get("accept") ?? "")) signals.push("accept-md");
  if (AGENT_PATHS.test(url.pathname)) signals.push("agent-path");
  if (!ua) signals.push("no-ua");
  if (ua && !/Mozilla\//.test(ua) && !hit && kind !== "monitor") signals.push("non-browser-ua");
  if (kind === "human" && signals.some((s) => ["web-bot-auth", "accept-md", "agent-path", "no-ua", "non-browser-ua"].includes(s) || s.startsWith("cf-verified"))) {
    kind = "agent";
    agent = cf?.verifiedBotCategory ? "verified-bot" : "unknown-agent";
    operator ||= "unknown";
  }
  return { kind, agent, operator, signals: signals.join(","), src: sourceOf(req, url) };
}

// Source channel: ?src= (only [a-z0-9._-], max 40), otherwise the host of an external Referer.
function sourceOf(req: Request, url: URL): string {
  const q = (url.searchParams.get("src") ?? "").toLowerCase();
  if (/^[a-z0-9._-]{1,40}$/.test(q)) return q;
  try {
    const ref = new URL(req.headers.get("referer") ?? "");
    if (ref.host && ref.host !== url.host && !ref.host.endsWith("." + url.host)) return "ref:" + ref.host.slice(0, 60);
  } catch {
    // no or invalid Referer
  }
  return "";
}

// [resource, detail]; resource null = not logged (admin, health, static files).
export function resourceOf(req: Request, url: URL): [string | null, string] {
  const p = url.pathname;
  let m: RegExpMatchArray | null;
  if (p.startsWith("/admin/") || p === "/health") return [null, ""];
  if (p === "/mcp") return ["mcp", ""];
  if ((m = p.match(/^\/s\/(.+)\/mcp$/))) return ["mcp", m[1]!];
  if ((m = p.match(/^\/skills\/(.+?)(\.md)?$/))) return ["instruction", m[1]!];
  if ((m = p.match(/^\/\.well-known\/agent-skills\/([^/]+)\/SKILL\.md$/))) return ["instruction", m[1]!];
  if (p.startsWith("/.well-known/")) return ["catalog", p.slice(13)];
  if (p === "/mcp/server-card" || p.startsWith("/ard/") || p.startsWith("/attestations/") || p === "/evaluations/ai-catalog.json") return ["catalog", p.slice(1)];
  if (/^\/v0(\.1)?\//.test(p) || /^\/s\/.+\/server\.json$/.test(p)) return ["catalog", p];
  if (p === "/llms.txt") return ["llms", "llms.txt"];
  if (p.endsWith(".md") || /text\/markdown/i.test(req.headers.get("accept") ?? "")) return ["markdown", ""];
  if (/\.[a-z0-9]{2,5}$/i.test(p)) return [null, ""];
  if (p === "/" && url.searchParams.has("q")) return ["search", ""];
  return ["page", ""];
}

// IP → its /24 (IPv4) or /48 (IPv6) prefix; "" when it is not an IP. The full address is never kept.
export function ipPrefix(ip: string): string {
  const v4 = (a: string) => {
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(a);
    return m && m.slice(1).every((n) => Number(n) <= 255) ? `${Number(m[1])}.${Number(m[2])}.${Number(m[3])}.0/24` : "";
  };
  if (!ip.includes(":")) return v4(ip);
  const lower = ip.toLowerCase();
  if (lower.startsWith("::ffff:") && lower.includes(".")) return v4(lower.slice(7));
  const halves = lower.split("::");
  if (halves.length > 2) return "";
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return "";
  const parts = [...head, ...Array<string>(missing).fill("0"), ...tail];
  if (!parts.every((h) => /^[0-9a-f]{1,4}$/.test(h))) return "";
  return `${parts.slice(0, 3).map((h) => parseInt(h, 16).toString(16)).join(":")}::/48`;
}

// One MCP call: `key` = its JSON-RPC id (JSON), null for a notification; `token` = `method[:target]`, every part
// validated, so a caller cannot forge a separator or a second call.
export type McpCall = { key: string | null; token: string };
const NAME_RE = /^[A-Za-z0-9_./-]{1,40}$/;
const PATH_RE = /^[a-z0-9-]+(\/[A-Za-z0-9._-]+)*$/;
const name = (v: unknown) => (typeof v === "string" && NAME_RE.test(v) ? v : "invalid");
const skillId = (v: unknown) => (typeof v === "string" && v.length <= 200 && ID_RE.test(v) ? v : "invalid");
const skillPath = (v: unknown) => (typeof v === "string" && v.length <= 200 && PATH_RE.test(v) ? v : "invalid");

// MCP calls in a request body and the client from initialize. Search text and other arguments are never kept, except
// the declared model on `search`, parsed (M18).
export async function mcpCalls(req: Request): Promise<{ calls: McpCall[]; client: string }> {
  let client = "";
  if (Number(req.headers.get("content-length") ?? 0) > 64 * 1024) return { calls: [], client }; // the MCP handlers refuse it anyway
  try {
    const body = (await req.clone().json()) as unknown;
    const msgs = (Array.isArray(body) ? body : [body]) as { id?: unknown; method?: unknown; params?: Record<string, unknown> }[];
    const ids = msgs.map((m) => (m && "id" in m && m.id !== null && m.id !== undefined ? JSON.stringify(m.id) : null));
    const calls = msgs.flatMap((m, i): McpCall[] => {
      if (typeof m?.method !== "string") return [];
      // A repeated id cannot be matched to its response: no outcome for it (logged as a failure).
      const key = ids[i] !== null && ids.indexOf(ids[i]!) === ids.lastIndexOf(ids[i]!) ? ids[i]! : ids[i] === null ? null : "dup";
      const method = name(m.method);
      const p = (typeof m.params === "object" && m.params) || {};
      const info = p.clientInfo as { name?: string; version?: string } | undefined;
      if (method === "initialize" && typeof info?.name === "string") client = `${info.name}/${info.version ?? ""}`.slice(0, 80);
      const args = (typeof p.arguments === "object" && p.arguments) || {};
      const uri = typeof p.uri === "string" && p.uri.startsWith("skill://") ? p.uri.slice("skill://".length) : null;
      let token = method;
      if (method === "tools/call" && p.name === "fetch") token = `tools/call:fetch:${skillId((args as { id?: unknown }).id)}`;
      else if (method === "tools/call" && p.name === "search") {
        const model = readModelArg((args as Record<string, unknown>)[MODEL_ARG]);
        token = model ? `tools/call:search:model=${modelLabel(model)}` : "tools/call:search";
      } else if (method === "tools/call") token = `tools/call:${name(p.name)}`;
      else if (method === "skills/get") token = `skills/get:${uri !== null && uri.endsWith("/SKILL.md") ? skillId(uri.slice(0, -"/SKILL.md".length)) : "invalid"}`;
      else if (method === "resources/read") token = `resources/read:${uri !== null ? skillPath(uri) : "invalid"}`;
      return [{ key, token }];
    });
    return { calls, client };
  } catch {
    return { calls: [], client };
  }
}

// JSON-RPC response id (JSON) → ok | err, from a JSON body or SSE `data:` lines.
function outcomes(text: string): Map<string, "ok" | "err"> {
  const out = new Map<string, "ok" | "err">();
  const t = text.trimStart();
  const bodies = t.startsWith("{") || t.startsWith("[") ? [t] : t.split("\n").filter((l) => l.startsWith("data: ")).map((l) => l.slice(6));
  for (const b of bodies) {
    try {
      const j = JSON.parse(b) as unknown;
      for (const m of (Array.isArray(j) ? j : [j]) as { id?: unknown; error?: unknown; result?: { isError?: unknown } }[]) {
        if (m && m.id !== undefined && m.id !== null) out.set(JSON.stringify(m.id), m.error !== undefined || m.result?.isError === true ? "err" : "ok");
      }
    } catch {
      // not JSON-RPC: no outcome
    }
  }
  return out;
}

// blob7 for MCP requests: each call with its own outcome; a call with no matching response is a failure.
export function callLog(calls: McpCall[], responseText: string): string {
  const done = outcomes(responseText);
  const tokens = calls.map((c) => `${c.token}#${c.key === null ? "none" : (done.get(c.key) ?? "err")}`);
  let line = "";
  let kept = 0;
  for (const t of tokens) {
    const next = line ? `${line} ${t}` : t;
    const rest = tokens.length - kept - 1;
    if (next.length + (rest ? ` +${rest}`.length : 0) > 200) break;
    line = next;
    kept++;
  }
  return kept < tokens.length ? `${line} +${tokens.length - kept}` : line;
}

const sha16 = async (s: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");

// Logs one request after the response. JSON-RPC errors are counted from the (small, buffered) MCP response.
export async function logRequest(env: Env, req: Request, res: Response, ms: number, mcp: { calls: McpCall[]; client: string } | null, tokenId = ""): Promise<void> {
  try {
    const url = new URL(req.url);
    const [resource, detail] = resourceOf(req, url);
    if (!resource || !env.AGENT_LOG) return;
    const who = classify(req, url);
    let errors = 0;
    let calls = "";
    let client = mcp?.client ?? "";
    const prefix = ipPrefix(req.headers.get("cf-connecting-ip") ?? "");
    if (mcp) {
      const text = await res.clone().text();
      errors = (text.match(/"error":\{/g) ?? []).length + (text.match(/"isError":true/g) ?? []).length;
      calls = callLog(mcp.calls, text);
      // M18: the client name on every MCP call. The hub is stateless (no session id): carry the name from the last
      // successful initialize by the same IP prefix and user agent.
      const key = `mcp-client:${prefix}:${await sha16(req.headers.get("user-agent") ?? "")}`;
      if (client && calls.includes("initialize#ok")) await env.CACHE.put(key, client, { expirationTtl: 86400 });
      else if (!client && prefix) client = (await env.CACHE.get(key)) ?? "";
    }
    const cf = (req as { cf?: { country?: string; asn?: number } }).cf;
    const country = String(cf?.country ?? "");
    env.AGENT_LOG.writeDataPoint({
      indexes: [who.agent.slice(0, 96)],
      blobs: [url.host, who.kind, who.agent, who.operator, resource, url.pathname.slice(0, 200), mcp ? calls : detail.slice(0, 200),
        req.method, country, who.signals, tokenId, who.src, client, prefix],
      doubles: [1, res.status, Number(res.headers.get("content-length") ?? 0), mcp ? ms : 0, errors, Number(cf?.asn ?? 0)],
    });
  } catch {
    // logging must never break a response
  }
}
