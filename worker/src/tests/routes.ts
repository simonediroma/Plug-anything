import { requireIngestToken } from "../catalog/admin";
import { AppError } from "../lib/errors";
import type { Route } from "../lib/router";
import { enqueueTest } from "./consumer";
import { referenceModels } from "./models";

const MAX_IDS = 500;
const MAX_BODY_BYTES = 64 * 1024;

// CR-5: one-off re-test of current versions (e.g. after the test method changes). Admin only, never automatic.
// Each job is a normal text run, one per model of the reference set (CR-7): cap, deferral and BYOK rules apply, and
// embodied skills then get their behaviour job per model. The way to measure the imported batch (not tested on ingest).
async function retestHandler(request: Request, env: Env): Promise<Response> {
  await requireIngestToken(request, env);
  const raw = await request.arrayBuffer();
  if (raw.byteLength > MAX_BODY_BYTES) throw new AppError("payload_too_large", "Request body too large", 413);
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    throw new AppError("invalid_request", "Body must be JSON", 400);
  }
  const ids = (body ?? {}) as { ids?: unknown; models?: unknown };
  if (ids.ids !== undefined && (!Array.isArray(ids.ids) || ids.ids.length > MAX_IDS || !ids.ids.every((i) => typeof i === "string"))) {
    throw new AppError("invalid_request", `ids must be a list of at most ${MAX_IDS} skill ids`, 400);
  }
  // M17: `models` narrows the run to some reference models (e.g. a new suite measured on one model before the catalog).
  const refs = referenceModels(env).map((m) => m.ref);
  const models = ids.models;
  if (models !== undefined && (!Array.isArray(models) || models.length === 0 || !models.every((m) => typeof m === "string" && refs.includes(m)))) {
    throw new AppError("invalid_request", "models must be a list of reference models", 400);
  }
  const { results } = await env.DB.prepare("SELECT id, current_version FROM skills ORDER BY id").all<{ id: string; current_version: string }>();
  const wanted = ids.ids as string[] | undefined;
  const rows = wanted ? results.filter((r) => wanted.includes(r.id)) : results;
  const enqueued: { id: string; runIds: string[] }[] = [];
  for (const r of rows) enqueued.push({ id: r.id, runIds: await enqueueTest(env, r.id, r.current_version, models as string[] | undefined) });
  const skipped = wanted ? wanted.filter((id) => !rows.some((r) => r.id === id)) : [];
  return Response.json({ enqueued, skipped });
}

export const routes: Route[] = [{ method: "POST", path: "/admin/retest", handler: retestHandler }];
