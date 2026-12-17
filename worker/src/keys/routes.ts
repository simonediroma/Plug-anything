import { AppError } from "../lib/errors";
import type { Route } from "../lib/router";
import { assertSameOrigin, callbackHandler, logoutHandler, requireLogin, startHandler } from "./oauth";
import { deleteFormHandler, saveFormHandler, settingsPageHandler } from "./settings-page";
import { deleteKey, listKeys, parseProvider, saveKey } from "./store";

const MAX_BODY_BYTES = 4096;

async function readJson(request: Request): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new AppError("invalid_request", "Body too large", 413);
  try {
    const body = JSON.parse(text) as unknown;
    if (body && typeof body === "object" && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    // falls through
  }
  throw new AppError("invalid_request", "Body must be a JSON object", 400);
}

// Routes owned by M8; registered in index.ts. Contributors only: the hub itself needs no account.
export const routes: Route[] = [
  { method: "GET", path: "/auth/github", handler: startHandler },
  { method: "GET", path: "/auth/github/callback", handler: callbackHandler },
  { method: "POST", path: "/auth/logout", handler: logoutHandler },
  {
    method: "GET",
    path: "/api/keys",
    handler: async (request, env) => {
      const keys = await listKeys(env, await requireLogin(request, env));
      return Response.json({ keys }, { headers: { "cache-control": "private, no-store" } });
    },
  },
  {
    method: "POST",
    path: "/api/keys",
    handler: async (request, env) => {
      assertSameOrigin(request, env);
      const login = await requireLogin(request, env);
      return Response.json(await saveKey(env, login, await readJson(request)), { status: 201 });
    },
  },
  {
    method: "DELETE",
    path: "/api/keys/:provider",
    handler: async (request, env, params) => {
      assertSameOrigin(request, env);
      const login = await requireLogin(request, env);
      if (!(await deleteKey(env, login, parseProvider(params.provider)))) throw new AppError("not_found", "No key for this provider", 404);
      return new Response(null, { status: 204 });
    },
  },
  { method: "GET", path: "/contribute/keys", handler: settingsPageHandler },
  { method: "POST", path: "/contribute/keys", handler: saveFormHandler },
  { method: "POST", path: "/contribute/keys/delete", handler: deleteFormHandler },
];
