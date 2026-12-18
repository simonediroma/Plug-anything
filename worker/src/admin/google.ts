// Google account connection for the Search Console tab (OAuth 2.0 web server flow), ported from
// claudeghostwriter.com edge/admin-google.js. Both routes sit behind the dashboard's Basic auth.
//   /admin/google/connect   → Google consent screen (scope webmasters.readonly, offline access)
//   /admin/google/callback  → exchanges the code and shows the refresh token once, to be saved as the
//                             GSC_REFRESH_TOKEN secret (it is not stored anywhere else)
import { escapeHtml as esc } from "../site/html";
import type { AdminEnv } from "./sources";

const SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
const STATE_COOKIE = "__Host-pa_gsc_state";

const redirectUri = (env: AdminEnv) => new URL("/admin/google/callback", env.APP_URL).href;
export const oauthConfigured = (env: AdminEnv) => Boolean(env.GSC_OAUTH_CLIENT_ID && env.GSC_OAUTH_CLIENT_SECRET);

export async function handleGoogle(req: Request, url: URL, env: AdminEnv, page: (body: string) => string): Promise<Response> {
  const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Content-Type": "text/html; charset=utf-8" };
  if (!oauthConfigured(env)) return new Response(page(`<p class="warn">Set the GSC_OAUTH_CLIENT_ID and GSC_OAUTH_CLIENT_SECRET secrets first.</p>`), { status: 503, headers });

  if (url.pathname === "/admin/google/connect") {
    const state = crypto.randomUUID();
    const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    auth.search = new URLSearchParams({ client_id: env.GSC_OAUTH_CLIENT_ID!, redirect_uri: redirectUri(env), response_type: "code",
      scope: SCOPE, access_type: "offline", prompt: "consent", include_granted_scopes: "true", state }).toString();
    return new Response(null, { status: 302, headers: { Location: auth.href, "Cache-Control": "no-store",
      "Set-Cookie": `${STATE_COOKIE}=${state}; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax` } });
  }

  // /admin/google/callback
  const cookie = (req.headers.get("cookie") ?? "").match(new RegExp(`(?:^|;\\s*)${STATE_COOKIE}=([^;]+)`))?.[1];
  const clear = `${STATE_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
  if (url.searchParams.get("error")) return new Response(page(`<p class="warn">Google: ${esc(url.searchParams.get("error")!)}</p>`), { status: 400, headers });
  if (!cookie || cookie !== url.searchParams.get("state")) {
    return new Response(page(`<p class="warn">Invalid or expired state: <a href="/admin/google/connect">start again</a>.</p>`), { status: 400, headers });
  }
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code: url.searchParams.get("code") ?? "", client_id: env.GSC_OAUTH_CLIENT_ID!,
      client_secret: env.GSC_OAUTH_CLIENT_SECRET!, redirect_uri: redirectUri(env), grant_type: "authorization_code" }),
  });
  const d = (await res.json().catch(() => ({}))) as { refresh_token?: string; error?: string; error_description?: string };
  if (!d.refresh_token) {
    return new Response(page(`<p class="warn">No refresh token from Google (${esc(d.error_description || d.error || "HTTP " + res.status)}).
      <a href="/admin/google/connect">Try again</a>.</p>`), { status: 502, headers: { ...headers, "Set-Cookie": clear } });
  }
  return new Response(page(`<section><h2>Google account connected</h2>
<p>Last step: save this value as the <b>GSC_REFRESH_TOKEN</b> secret of the <b>plug-anything</b> Worker
(<code>npx wrangler secret put GSC_REFRESH_TOKEN</code>, or Cloudflare → Workers &amp; Pages → plug-anything → Settings → Variables and Secrets).
It is shown only now and is not stored anywhere else.</p>
<textarea readonly rows="3">${esc(d.refresh_token)}</textarea>
<p>Then open the <a href="/admin/stats?tab=search">Search Console tab</a>.</p></section>`), { headers: { ...headers, "Set-Cookie": clear } });
}

// Access token from the stored refresh token.
export async function userToken(env: AdminEnv): Promise<string> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: env.GSC_OAUTH_CLIENT_ID ?? "", client_secret: env.GSC_OAUTH_CLIENT_SECRET ?? "",
      refresh_token: env.GSC_REFRESH_TOKEN ?? "", grant_type: "refresh_token" }),
  });
  const d = (await res.json().catch(() => ({}))) as { access_token?: string; error?: string; error_description?: string };
  if (!d.access_token) {
    throw new Error(`Google auth: ${d.error_description || d.error || "HTTP " + res.status}` +
      (d.error === "invalid_grant" ? " — the connection expired or was revoked: reconnect from the Search Console tab." : ""));
  }
  return d.access_token;
}
