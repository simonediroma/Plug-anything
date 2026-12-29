import { requireIngestToken } from "../catalog/admin";
import type { DatedScore } from "../catalog/scores";
import { cachedEvaluation, CATALOG_TYPE, catalogDocument, hexParam } from "../hub/ard/catalog";
import type { ArdEntry } from "../hub/ard/entries";
import { signer } from "../hub/ard/identity";
import { wellFormed } from "../hub/ard/jcs";
import { evaluationAttestation, evaluationBody, SKILL_TYPE, trustManifests } from "../hub/ard/trust";
import { cachedJson } from "../hub/registry/cache";
import { AppError } from "../lib/errors";
import type { Params, Route } from "../lib/router";
import { enqueueExternal } from "./consumer";
import { externalAvailable, externalSkills, rawUrl, sourceUrl, type ExternalSkill } from "./list";
import { evaluationsPage, evaluationsTwin } from "./page";
import { externalScores } from "./store";

const MAX_BODY_BYTES = 64 * 1024;
const hex = (e: ExternalSkill) => e.version.slice("sha256:".length);

const bodyOf = (e: ExternalSkill, scores: DatedScore[]): string =>
  evaluationBody({
    subject: e.files.map((f) => ({ name: f.path, sha256: f.sha256 })),
    skill: { id: e.id, version: e.version, url: sourceUrl(e) },
    scores,
  });

function requirePublic(env: Env): void {
  if (!externalAvailable(env)) throw new AppError("not_found", "No external evaluations on this instance", 404);
}

// GET /evaluations/ai-catalog.json: measured external skills, each with our manifest as a third party. We never claim to
// publish them: the contributor is us, the identifier and URL are the source's.
function externalCatalogHandler(request: Request, env: Env): Promise<Response> {
  requirePublic(env);
  return cachedJson(request, env, "evaluations-catalog", async () => {
    const skills = externalSkills(env);
    const scores = await externalScores(env, skills);
    const key = await signer(env);
    const entries: ArdEntry[] = [];
    for (const e of skills) {
      const mine = scores.get(e.id);
      if (!mine) continue;
      const subject = { identifier: e.identifier, type: SKILL_TYPE, digest: `sha256:${e.files[0]!.sha256}` };
      const attestation = await evaluationAttestation(`${env.APP_URL}/attestations/external/${hex(e)}.json`, bodyOf(e, mine));
      const manifests = await trustManifests(env, key, subject, { attestations: [attestation] });
      entries.push({ ...subject, url: rawUrl(e, "SKILL.md"), displayName: wellFormed(e.name), description: wellFormed(e.description), trustManifests: manifests });
    }
    return catalogDocument(env, entries);
  }, CATALOG_TYPE);
}

function externalEvaluationHandler(request: Request, env: Env, { file = "" }: Params): Promise<Response> {
  requirePublic(env);
  const version = `sha256:${hexParam(file)}`;
  return cachedEvaluation(request, env, `external-evaluation:${version}`, async () => {
    const skill = externalSkills(env).find((e) => e.version === version);
    const scores = skill && (await externalScores(env, [skill])).get(skill.id);
    return skill && scores ? bodyOf(skill, scores) : null;
  });
}

// POST /admin/external-test {ids?, force?}: starts measurements. Admin only, never automatic; ids come from the list.
async function externalTestHandler(request: Request, env: Env): Promise<Response> {
  await requireIngestToken(request, env);
  requirePublic(env);
  const raw = await request.arrayBuffer();
  if (raw.byteLength > MAX_BODY_BYTES) throw new AppError("payload_too_large", "Request body too large", 413);
  let body: { ids?: unknown; force?: unknown } | null;
  try {
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    throw new AppError("invalid_request", "Body must be JSON", 400);
  }
  const { ids, force = false } = body ?? {};
  if (ids !== undefined && (!Array.isArray(ids) || !ids.every((i) => typeof i === "string"))) throw new AppError("invalid_request", "ids must be a list of external skill ids", 400);
  if (typeof force !== "boolean") throw new AppError("invalid_request", "force must be a boolean", 400);
  const skills = externalSkills(env).filter((e) => ids === undefined || (ids as string[]).includes(e.id));
  const enqueued: { id: string; runIds: string[] }[] = [];
  for (const e of skills) enqueued.push({ id: e.id, runIds: await enqueueExternal(env, e, force) });
  return Response.json({ enqueued, skipped: ((ids as string[] | undefined) ?? []).filter((id) => !skills.some((e) => e.id === id)) });
}

export const routes: Route[] = [
  { method: "GET", path: "/evaluations", handler: evaluationsPage },
  { method: "GET", path: "/evaluations.md", handler: evaluationsTwin },
  { method: "GET", path: "/evaluations/ai-catalog.json", handler: externalCatalogHandler },
  { method: "GET", path: "/attestations/external/:file", handler: externalEvaluationHandler },
  { method: "POST", path: "/admin/external-test", handler: externalTestHandler },
];
