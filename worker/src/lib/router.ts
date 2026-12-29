import type { AccessIdentity } from "./access";
import { AppError, errorResponse, type ErrorShape } from "./errors";

export type Params = Record<string, string>;
// `identity` is the verified Access identity in company mode (M22), null on the public hub.
export type Handler = (request: Request, env: Env, params: Params, identity: AccessIdentity | null) => Response | Promise<Response>;
// `path` is literal, or has params: `:name` matches one segment, `:name+` one or more (skill ids contain `/`).
export type Route = { method: string; path: string; handler: Handler; errors?: ErrorShape };

function match(pattern: string, pathname: string): Params | null {
  const names: string[] = [];
  const source = pattern.replace(/:(\w+)(\+?)|[^:]+/g, (part, name: string | undefined, plus: string) => {
    if (!name) return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    names.push(name);
    return plus ? "([^/]+(?:/[^/]+)*)" : "([^/]+)";
  });
  const m = new RegExp(`^${source}$`).exec(pathname);
  if (!m) return null;
  try {
    return Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(m[i + 1] ?? "")]));
  } catch {
    throw new AppError("invalid_request", "Malformed path encoding", 400);
  }
}

// HEAD (uptime checks, crawlers) runs the GET route and drops the body: same status and headers (RFC 9110 §9.3.2).
export async function handle(request: Request, env: Env, routes: Route[], identity: AccessIdentity | null = null): Promise<Response> {
  if (request.method !== "HEAD") return dispatch(request, env, routes, identity);
  const res = await dispatch(new Request(request, { method: "GET" }), env, routes, identity);
  return new Response(null, { status: res.status, statusText: res.statusText, headers: res.headers });
}

// The only place that turns failures into HTTP error bodies.
async function dispatch(request: Request, env: Env, routes: Route[], identity: AccessIdentity | null): Promise<Response> {
  const { pathname } = new URL(request.url);
  let shape: ErrorShape | undefined;
  try {
    for (const route of routes) {
      if (route.method !== request.method) continue;
      const params = match(route.path, pathname);
      if (!params) continue;
      shape = route.errors;
      return await route.handler(request, env, params, identity);
    }
    throw new AppError("not_found", `No route for ${request.method} ${pathname}`, 404);
  } catch (err) {
    if (err instanceof AppError) return errorResponse(err.code, err.message, err.status, shape);
    console.error("unhandled error", err instanceof Error ? err.name : typeof err);
    return errorResponse("internal", "Internal error", 500, shape);
  }
}
