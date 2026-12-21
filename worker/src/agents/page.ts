import { html, type SafeHtml } from "../site/html";
import { htmlPage } from "../site/layout";
import type { AgentTokenRow } from "./store";

const PATH = "/admin/agents";
const date = (iso: string | null) => (iso ? html`<time datetime="${iso}">${iso.slice(0, 16).replace("T", " ")}</time>` : "—");

// Names are company input: every value goes through the escaping `html` template.
function page(env: Env, main: SafeHtml): Response {
  const res = htmlPage(env, { title: "Agent tokens", description: "Issue and revoke per-agent tokens for this instance's MCP routes.", path: PATH, jsonLd: {}, noindex: true }, main);
  res.headers.set("cache-control", "private, no-store");
  return res;
}

const createForm = html`<h2>Issue a token</h2>
<form method="post" action="${PATH}">
<label for="name">Agent name</label>
<input id="name" name="name" required maxlength="80" autocomplete="off">
<button type="submit">Create token</button>
</form>`;

export function listPage(env: Env, tokens: AgentTokenRow[]): Response {
  return page(
    env,
    html`<h1>Agent tokens</h1>
<p>Each autonomous agent gets its own token for <code>/mcp</code> and <code>/s/&lt;id&gt;/mcp</code>, sent as <code>Authorization: Bearer &lt;token&gt;</code>. Revoking one cuts off that agent only. Tokens open no other route.</p>
${createForm}
<h2>Tokens</h2>
${
  tokens.length === 0
    ? html`<p>No tokens issued.</p>`
    : html`<table><thead><tr><th scope="col">Name</th><th scope="col">Created by</th><th scope="col">Created</th><th scope="col">Last used</th><th scope="col">Status</th></tr></thead><tbody>
${tokens.map(
  (t) => html`<tr><td>${t.name}</td><td>${t.createdBy}</td><td>${date(t.createdAt)}</td><td>${date(t.lastUsedAt)}</td>
<td>${
    t.revokedAt
      ? html`Revoked ${date(t.revokedAt)}`
      : html`<form method="post" action="${PATH}/revoke"><input type="hidden" name="id" value="${t.id}"><button type="submit" aria-label="Revoke the token ${t.name}">Revoke</button></form>`
  }</td></tr>`,
)}
</tbody></table>`
}`,
  );
}

// The only time the plain token is shown: on the create response itself, never in a URL or a later page.
export function createdPage(env: Env, name: string, token: string): Response {
  return page(
    env,
    html`<h1>Token created</h1>
<p>Copy the token for <strong>${name}</strong> now: it is not stored and will not be shown again.</p>
<p><label for="token">Token</label> <input id="token" readonly value="${token}" size="60"></p>
<p>The agent sends it on every MCP request as <code>Authorization: Bearer &lt;token&gt;</code>.</p>
<p><a href="${PATH}">Back to agent tokens</a></p>`,
  );
}
