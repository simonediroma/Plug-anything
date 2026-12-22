import { AppError } from "../lib/errors";
import { BYOK_PROVIDERS, supportedModels } from "../lib/llm";
import { html } from "../site/html";
import { htmlPage } from "../site/layout";
import { assertSameOrigin, sessionUser, type SessionUser } from "./oauth";
import { deleteKey, listKeys, parseProvider, saveKey } from "./store";

const PATH = "/contribute/keys";
const MAX_FORM_BYTES = 4096;

// Fixed texts only: the page never reflects request input.
const ERRORS: Record<string, string> = {
  unknown_provider: "Choose a supported provider.",
  invalid_key: "That does not look like an API key.",
  unsupported_model: "That model is not supported for this provider.",
  key_rejected: "The provider rejected this key.",
  key_unusable: "The provider refused to serve this key, for example from an unsupported location.",
  model_unavailable: "The provider does not serve that model for this key. Choose another supported model.",
  payment_required: "The provider requires payment or credits on this key.",
  check_failed: "The provider refused the key check. Check the key and the model.",
  provider_unavailable: "Could not reach the provider to check the key. Try again later.",
  rate_limited: "Too many attempts. Wait a minute and try again.",
  not_found: "No key saved for that provider.",
};

export async function settingsPageHandler(request: Request, env: Env): Promise<Response> {
  const user = await sessionUser(request, env);
  const errorCode = new URL(request.url).searchParams.get("error");
  const error = errorCode ? (ERRORS[errorCode] ?? "Something went wrong. Try again.") : null;
  const keys = user ? await listKeys(env, user.id) : [];
  const main = user
    ? html`<h1>Your API keys</h1>
<p>Signed in as <strong>${user.login}</strong>. Measured tests of skills submitted on your behalf run on your key, outside our monthly budget. Keys are stored encrypted and never shown again: only their last 4 characters.</p>
<form method="post" action="/auth/logout"><button type="submit">Sign out</button></form>
${error && html`<p role="alert" class="error">${error}</p>`}
<h2>Saved keys</h2>
${
  keys.length === 0
    ? html`<p>No keys saved.</p>`
    : html`<table><thead><tr><th scope="col">Provider</th><th scope="col">Key</th><th scope="col">Added</th><th scope="col">Actions</th></tr></thead><tbody>
${keys.map(
  (k) => html`<tr><td>${k.provider}</td><td>••••${k.last4}</td><td><time datetime="${k.createdAt}">${k.createdAt.slice(0, 10)}</time></td>
<td><form method="post" action="${PATH}/delete"><input type="hidden" name="provider" value="${k.provider}"><button type="submit">Delete ${k.provider} key</button></form></td></tr>`,
)}
</tbody></table>`
}
<h2>Add or replace a key</h2>
<form method="post" action="${PATH}">
<label for="provider">Provider</label>
<select id="provider" name="provider">${BYOK_PROVIDERS.map((p) => html`<option value="${p}">${p}</option>`)}</select>
<label for="key">API key</label>
<input id="key" name="key" type="password" autocomplete="off" required minlength="8" maxlength="512">
<label for="model">Model (optional)</label>
<input id="model" name="model" aria-describedby="model-help">
<p id="model-help">Leave empty to use ${env.TEST_MODEL} where the provider serves it; otherwise choose one. Supported: ${BYOK_PROVIDERS.map((p) => `${p}: ${supportedModels(p).join(", ")}`).join("; ")}.</p>
<button type="submit">Check and save key</button>
</form>`
    : html`<h1>Contributor API keys</h1>
<p>Contributors can bring their own LLM API key: measured tests of the skills they submit then run on their key.</p>
<p><a href="/auth/github">Sign in with GitHub</a> to manage your keys. We only read your public GitHub login and account id.</p>`;
  const res = htmlPage(
    env,
    { title: "Contributor API keys", description: "Manage the API keys used to test the skills you contribute.", path: PATH, jsonLd: {}, noindex: true },
    main,
  );
  res.headers.set("cache-control", "private, no-store");
  return res;
}

async function readForm(request: Request): Promise<URLSearchParams> {
  const text = await request.text();
  if (text.length > MAX_FORM_BYTES) throw new AppError("invalid_request", "Form too large", 413);
  return new URLSearchParams(text);
}

// Form posts (no JS): same rules as /api/keys, outcome shown on the page via a fixed error code.
async function formAction(request: Request, env: Env, action: (user: SessionUser, form: URLSearchParams) => Promise<void>): Promise<Response> {
  assertSameOrigin(request, env);
  const user = await sessionUser(request, env);
  let location = PATH;
  if (user) {
    try {
      await action(user, await readForm(request));
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      location = `${PATH}?error=${encodeURIComponent(e.code)}`;
    }
  }
  return new Response(null, { status: 303, headers: { location, "cache-control": "no-store" } });
}

export const saveFormHandler = (request: Request, env: Env) =>
  formAction(request, env, async (user, form) => {
    await saveKey(env, user, { provider: form.get("provider"), key: form.get("key"), model: form.get("model") });
  });

export const deleteFormHandler = (request: Request, env: Env) =>
  formAction(request, env, async (user, form) => {
    if (!(await deleteKey(env, user.id, parseProvider(form.get("provider"))))) throw new AppError("not_found", "No key for this provider", 404);
  });
