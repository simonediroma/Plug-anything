import type { Route } from "../../lib/router";
import { didHandler, serverCardHandler, skillEvaluationHandler, wellKnownCatalogHandler } from "./catalog";
import { exploreHandler, listHandler } from "./browse";
import { ardSearchHandler } from "./search";

// CR-11: AI Catalog 0.9 and ARD v1.0. In company mode these routes stay behind SSO: agent tokens do not open them
// (AGENT_PATH in lib/access.ts is unchanged).
export const routes: Route[] = [
  { method: "GET", path: "/.well-known/ai-catalog.json", handler: wellKnownCatalogHandler },
  { method: "GET", path: "/.well-known/ard.json", handler: wellKnownCatalogHandler },
  { method: "GET", path: "/.well-known/did.json", handler: didHandler },
  { method: "GET", path: "/mcp/server-card", handler: serverCardHandler },
  { method: "GET", path: "/attestations/skills/:file", handler: skillEvaluationHandler },
  { method: "POST", path: "/ard/search", handler: ardSearchHandler, errors: "ard" },
  { method: "GET", path: "/ard/agents", handler: listHandler, errors: "ard" },
  { method: "POST", path: "/ard/explore", handler: exploreHandler, errors: "ard" },
];
