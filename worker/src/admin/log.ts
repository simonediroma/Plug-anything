import { MODEL_ARG_RE, modelKey } from "../catalog/scores";
import { MODEL_ARG } from "../site/extensions";

// Request log for the admin dashboard: who arrives (agent, crawler, monitor, browser) and what they read.
// Observation only: never blocks, never throws. Workers Analytics Engine, binding AGENT_LOG.
// No IPs or personal data: the user agent is reduced to an agent name, the referrer to its host, search text is dropped.
// Ported from claudeghostwriter.com edge/agents.js; same data point schema, so the dashboard queries are shared:
//   index1 agent · blob1 site · blob2 kind (agent|crawler|monitor|human) · blob3 agent · blob4 operator · blob5 resource
//   blob6 path · blob7 detail (MCP calls, skill id; M18: `tools/call:search:model=<key>` with the declared model,
//   normalised; exports as `<skill id>/export/<format>`) · blob8 method · blob9 country · blob10 signals · blob11 agent token id (M23, company mode; never the token)
//   blob12 src (?src= or ref:<host>) · blob13 MCP client "name/version" (initialize only)
//   double1 1 · double2 HTTP status · double3 response bytes · double4 duration ms · double5 JSON-RPC errors (MCP)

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

const AGENT_PATHS = /^\/(\.well-known\/|llms\.txt$|mcp\/?$|s\/.+\/mcp$|v0(\.1)?\/)/;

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
  if (/^\/v0(\.1)?\//.test(p) || /^\/s\/.+\/server\.json$/.test(p)) return ["catalog", p];
  if (p === "/llms.txt") return ["llms", "llms.txt"];
  if (p.endsWith(".md") || /text\/markdown/i.test(req.headers.get("accept") ?? "")) return ["markdown", ""];
  if (/\.[a-z0-9]{2,5}$/i.test(p)) return [null, ""];
  if (p === "/" && url.searchParams.has("q")) return ["search", ""];
  return ["page", ""];
}

// MCP calls in a request body, e.g. "tools/call:fetch:<id> skills/get:<id>", and the client from initialize.
// Search text and other arguments are never kept, except the declared model on `search`, normalised (M18).
export async function mcpCalls(req: Request): Promise<{ calls: string; client: string }> {
  let client = "";
  if (Number(req.headers.get("content-length") ?? 0) > 64 * 1024) return { calls: "", client }; // the MCP handlers refuse it anyway
  try {
    const body = (await req.clone().json()) as unknown;
    const msgs = (Array.isArray(body) ? body : [body]) as { method?: string; params?: Record<string, unknown> }[];
    const calls = msgs.flatMap((m) => {
      if (typeof m?.method !== "string") return [];
      const p = m.params ?? {};
      const info = p.clientInfo as { name?: string; version?: string } | undefined;
      if (m.method === "initialize" && info?.name) client = `${info.name}/${info.version ?? ""}`.slice(0, 80);
      const uri = typeof p.uri === "string" ? p.uri.replace(/^skill:\/\//, "") : "";
      if (m.method === "tools/call" && p.name === "fetch") return [`tools/call:fetch:${(p.arguments as { id?: unknown })?.id ?? ""}`];
      // M18: the declared model, normalised, is a stop-criterion input; an invalid one is not logged (the call fails).
      const model = (p.arguments as Record<string, unknown> | undefined)?.[MODEL_ARG];
      if (m.method === "tools/call" && p.name === "search" && typeof model === "string" && MODEL_ARG_RE.test(model) && modelKey(model))
        return [`tools/call:search:model=${modelKey(model)}`];
      if (m.method === "tools/call") return [`tools/call:${String(p.name ?? "")}`];
      if (m.method === "skills/get") return [`skills/get:${uri.replace(/\/SKILL\.md$/, "")}`];
      if (m.method === "resources/read") return [`resources/read:${uri}`];
      return [m.method];
    });
    return { calls: calls.join(" ").slice(0, 200), client };
  } catch {
    return { calls: "", client };
  }
}

// Logs one request after the response. JSON-RPC errors are counted from the (small, buffered) MCP response.
export async function logRequest(env: Env, req: Request, res: Response, ms: number, mcp: { calls: string; client: string } | null, tokenId = ""): Promise<void> {
  try {
    const url = new URL(req.url);
    const [resource, detail] = resourceOf(req, url);
    if (!resource || !env.AGENT_LOG) return;
    const who = classify(req, url);
    let errors = 0;
    if (mcp) {
      const text = await res.clone().text();
      errors = (text.match(/"error":\{/g) ?? []).length + (text.match(/"isError":true/g) ?? []).length;
    }
    const country = String((req as { cf?: { country?: string } }).cf?.country ?? "");
    env.AGENT_LOG.writeDataPoint({
      indexes: [who.agent.slice(0, 96)],
      blobs: [url.host, who.kind, who.agent, who.operator, resource, url.pathname.slice(0, 200), (mcp?.calls || detail).slice(0, 200),
        req.method, country, who.signals, tokenId, who.src, mcp?.client ?? ""],
      doubles: [1, res.status, Number(res.headers.get("content-length") ?? 0), mcp ? ms : 0, errors],
    });
  } catch {
    // logging must never break a response
  }
}
