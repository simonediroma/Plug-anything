import { assertSameOrigin } from "../keys/oauth";
import type { AccessIdentity } from "../lib/access";
import { isCompany } from "../lib/access";
import { AppError } from "../lib/errors";
import type { Handler, Route } from "../lib/router";
import { createdPage, listPage } from "./page";
import { createAgentToken, ID_RE, listAgentTokens, parseName, revokeAgentToken } from "./store";

const MAX_FORM_BYTES = 4096;

// Company mode only (404 on the public hub), and only for a person signed in through Access: the gate has already
// verified the JWT; agent tokens never reach this path, and Access service tokens are machines, not people.
const forPeople =
  (handler: (request: Request, env: Env, person: AccessIdentity) => Promise<Response>): Handler =>
  (request, env, _params, identity) => {
    if (!isCompany(env)) throw new AppError("not_found", `No route for ${request.method} ${new URL(request.url).pathname}`, 404);
    if (!identity) throw new AppError("unauthorized", "A valid Cloudflare Access token is required", 401);
    if (identity.serviceToken || identity.agentTokenId) throw new AppError("forbidden", "Agent tokens are managed by people signed in through Access", 403);
    if (request.method === "POST") assertSameOrigin(request, env);
    return handler(request, env, identity);
  };

async function readForm(request: Request): Promise<URLSearchParams> {
  const text = await request.text();
  if (text.length > MAX_FORM_BYTES) throw new AppError("invalid_request", "Form too large", 413);
  return new URLSearchParams(text);
}

export const routes: Route[] = [
  { method: "GET", path: "/admin/agents", handler: forPeople(async (_req, env) => listPage(env, await listAgentTokens(env))) },
  {
    method: "POST",
    path: "/admin/agents",
    handler: forPeople(async (request, env, person) => {
      const name = parseName((await readForm(request)).get("name"));
      const { token } = await createAgentToken(env, name, person.email ?? person.sub);
      return createdPage(env, name, token);
    }),
  },
  {
    method: "POST",
    path: "/admin/agents/revoke",
    handler: forPeople(async (request, env) => {
      const id = (await readForm(request)).get("id") ?? "";
      if (!ID_RE.test(id)) throw new AppError("invalid_request", "Malformed token id", 400);
      if (!(await revokeAgentToken(env, id))) throw new AppError("not_found", "Unknown token id", 404);
      return new Response(null, { status: 303, headers: { location: "/admin/agents", "cache-control": "no-store" } });
    }),
  },
];
