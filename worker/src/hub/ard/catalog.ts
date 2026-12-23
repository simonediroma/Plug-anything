import { AppError } from "../../lib/errors";
import type { Params } from "../../lib/router";
import { cachedJson } from "../registry/cache";
import { listedCacheScope } from "../registry/listed";
import { skillEntries, skillEvaluation, type ArdEntry } from "./entries";
import { externalAvailable } from "../../external/list";
import { publisherDomain, did, didDocument, signer, urn } from "./identity";

export const CATALOG_TYPE = "application/ai-catalog+json";
const CARD_TYPE = "application/mcp-server-card+json";
// AI Catalog 0.9 is a release candidate: its implementations must send "0.9" (CR-10 limitation: revisit at 1.0).
export const SPEC_VERSION = "0.9";
const HUB_DESCRIPTION = "Search agent skills, load them over MCP and see how much each one helps, measured per model with and without the skill.";

export async function catalogDocument(env: Env, entries: object[]): Promise<object> {
  return {
    specVersion: SPEC_VERSION,
    host: {
      displayName: "Plug-Anything",
      identifier: (await signer(env)) ? did(env) : `https://${publisherDomain(env)}`,
      documentationUrl: `${env.APP_URL}/docs/connect`,
      logoUrl: `${env.APP_URL}/favicon.svg`,
    },
    entries,
  };
}

// The hub itself, its search endpoint and the evaluations of external skills, then every skill.
function hubEntries(env: Env): ArdEntry[] {
  return [
    {
      identifier: urn(env, "hub", "mcp"),
      type: CARD_TYPE,
      url: `${env.APP_URL}/mcp/server-card`,
      displayName: "Plug-Anything hub",
      description: HUB_DESCRIPTION,
      tags: ["skills", "mcp", "search", "evaluation"],
      capabilities: ["search", "fetch"],
      representativeQueries: ["find an agent skill for this task", "which skill measurably helps my model", "load a skill over MCP", "search for a skill my robot can use"],
    },
    {
      identifier: urn(env, "registry", "ard"),
      type: "application/ai-registry+json",
      url: `${env.APP_URL}/ard`,
      displayName: "Plug-Anything skill search",
      description: "ARD search over the Plug-Anything catalog; results carry measured evaluations as attestations.",
      tags: ["skills", "search"],
      representativeQueries: ["search a registry of agent skills", "find skills with measured scores"],
    },
    ...(externalAvailable(env)
      ? [
          {
            identifier: urn(env, "evaluations", "catalog"),
            type: CATALOG_TYPE,
            url: `${env.APP_URL}/evaluations/ai-catalog.json`,
            displayName: "Independent skill evaluations",
            description: "Skills hosted elsewhere that Plug-Anything has measured with and without the skill.",
            tags: ["skills", "evaluation", "marketing"],
            representativeQueries: ["which marketing skills actually help", "independent evaluation of agent skills"],
          },
        ]
      : []),
  ];
}

// GET /.well-known/ai-catalog.json and /.well-known/ard.json: the same bytes (ARD v1.0 §5.1).
export async function wellKnownCatalogHandler(request: Request, env: Env): Promise<Response> {
  const key = `${await listedCacheScope(env)}:ai-catalog`;
  return cachedJson(request, env, key, async () => catalogDocument(env, [...hubEntries(env), ...(await skillEntries(env)).values()]), CATALOG_TYPE);
}

// The hub's MCP Server Card (SEP-2127, experimental), at its recommended location.
export function serverCardHandler(_request: Request, env: Env): Response {
  const card = {
    $schema: "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json",
    name: "io.github.simonediroma/plug-anything",
    version: "0.0.0",
    title: "Plug-Anything",
    description: "Search agent skills, load them over MCP, and see measured scores per model.",
    websiteUrl: env.APP_URL,
    remotes: [{ type: "streamable-http", url: `${env.APP_URL}/mcp` }],
  };
  return new Response(JSON.stringify(card), { headers: { "access-control-allow-origin": "*", "cache-control": "public, max-age=3600", "content-type": CARD_TYPE } });
}

// GET /.well-known/did.json: only when manifests are signed.
export async function didHandler(_request: Request, env: Env): Promise<Response> {
  const s = await signer(env);
  if (!s) throw new AppError("not_found", "Manifests are not signed on this deployment", 404);
  // Short cache: removing a key here is how it is revoked.
  return new Response(JSON.stringify(didDocument(s)), { headers: { "access-control-allow-origin": "*", "cache-control": "public, max-age=300", "content-type": "application/did+json" } });
}

export function hexParam(file: string): string {
  const m = /^([0-9a-f]{64})\.json$/.exec(file);
  if (!m) throw new AppError("not_found", "Unknown evaluation", 404);
  return m[1]!;
}

// The bytes the catalog's attestation digest covers (evaluationBody has no integer-like keys, so parsing keeps them; tested).
export async function cachedEvaluation(request: Request, env: Env, key: string, build: () => Promise<string | null>): Promise<Response> {
  return cachedJson(request, env, key, async () => {
    const body = await build();
    if (body === null) throw new AppError("not_found", "Unknown evaluation", 404);
    return JSON.parse(body);
  });
}

export function skillEvaluationHandler(request: Request, env: Env, { file = "" }: Params): Promise<Response> {
  const version = hexParam(file);
  return cachedEvaluation(request, env, `evaluation:${version}`, () => skillEvaluation(env, version));
}
