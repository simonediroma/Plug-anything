import type { Route } from "../lib/router";
import { benchmarkPage, benchmarkTwin, suiteFile } from "./page";

// M17: benchmark suite pages and files. Twins precede the pages they mirror; files precede both.
export const routes: Route[] = [
  { method: "GET", path: "/benchmarks/:name/suite.json", handler: suiteFile },
  { method: "GET", path: "/benchmarks/:name/:version/suite.json", handler: suiteFile },
  { method: "GET", path: "/benchmarks/:name.md", handler: benchmarkTwin },
  { method: "GET", path: "/benchmarks/:name", handler: benchmarkPage },
];
