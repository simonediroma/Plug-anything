import type { Route } from "../lib/router";
import { skillServerHandler } from "./server";

// One SEP-2640 server per skill. GET/DELETE reach the MCP handler, which answers 405 (stateless).
export const routes: Route[] = ["POST", "GET", "DELETE"].map((method) => ({ method, path: "/s/:id+/mcp", handler: skillServerHandler }));
