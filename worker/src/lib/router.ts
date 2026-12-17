import { AppError, errorResponse } from "./errors";

export type Handler = (request: Request, env: Env) => Response | Promise<Response>;
export type Route = { method: string; path: string; handler: Handler };

// The only place that turns failures into HTTP error bodies.
export async function handle(request: Request, env: Env, routes: Route[]): Promise<Response> {
  const { pathname } = new URL(request.url);
  const route = routes.find((r) => r.method === request.method && r.path === pathname);
  try {
    if (!route) throw new AppError("not_found", `No route for ${request.method} ${pathname}`, 404);
    return await route.handler(request, env);
  } catch (err) {
    if (err instanceof AppError) return errorResponse(err.code, err.message, err.status);
    console.error("unhandled error", err instanceof Error ? err.name : typeof err);
    return errorResponse("internal", "Internal error", 500);
  }
}
