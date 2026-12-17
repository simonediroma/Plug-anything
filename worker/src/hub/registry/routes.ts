import type { Route } from "../../lib/router";
import { getServerHandler, getVersionHandler, listServersHandler, listVersionsHandler } from "./registry-api";
import { serverJsonHandler } from "./server-json";
import { fileHandler, indexHandler } from "./well-known";

// Routes owned by M9; registered in index.ts. Registry paths are served under /v0 and /v0.1 (same shapes, as the
// official registry does); `:name` is the URL-encoded server name (`io.github.simonediroma%2F<name>`).
export const routes: Route[] = [
  { method: "GET", path: "/s/:id+/server.json", handler: serverJsonHandler },
  ...["/v0", "/v0.1"].flatMap((v) => [
    { method: "GET", path: `${v}/servers`, handler: listServersHandler },
    { method: "GET", path: `${v}/servers/:name/versions`, handler: listVersionsHandler },
    { method: "GET", path: `${v}/servers/:name/versions/:version`, handler: getVersionHandler },
  ]),
  { method: "GET", path: "/v0/servers/:name", handler: getServerHandler },
  // The Discovery RFC requires GET and HEAD.
  ...["GET", "HEAD"].flatMap((method) => [
    { method, path: "/.well-known/agent-skills/index.json", handler: indexHandler },
    { method, path: "/.well-known/agent-skills/:name/:path+", handler: fileHandler },
  ]),
];
