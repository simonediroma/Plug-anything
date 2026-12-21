import { AppError } from "../lib/errors";
import { enqueueTestIfNew } from "../tests/consumer";
import { parseProvenance } from "./provenance";
import { ingestSkill, MAX_BYTES } from "./store";

export const IMPORTED_PREFIX = "imported/";

// base64 inflates by 4/3; leave room for JSON framing.
const MAX_BODY_BYTES = Math.ceil((MAX_BYTES * 4) / 3) + 1024 * 1024;

async function tokenMatches(given: string, expected: string): Promise<boolean> {
  // Hash both sides so the comparison is constant-time regardless of length.
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(given)),
    crypto.subtle.digest("SHA-256", enc.encode(expected)),
  ]);
  return crypto.subtle.timingSafeEqual(a, b);
}

function bad(message: string): AppError {
  return new AppError("invalid_request", message, 400);
}

function decodeBase64(value: string): Uint8Array {
  let binary: string;
  try {
    binary = atob(value);
  } catch {
    throw bad("contentBase64 is not valid base64");
  }
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

// Admin routes (ingest, CR-5 re-test) share one bearer token.
export async function requireIngestToken(request: Request, env: Env): Promise<void> {
  const auth = request.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice("Bearer ".length) : "";
  if (!env.INGEST_TOKEN || !token || !(await tokenMatches(token, env.INGEST_TOKEN))) {
    throw new AppError("unauthorized", "Missing or invalid bearer token", 401);
  }
}

export async function ingestHandler(request: Request, env: Env): Promise<Response> {
  await requireIngestToken(request, env);

  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) throw new AppError("payload_too_large", "Request body too large", 413);
  const raw = await request.arrayBuffer();
  if (raw.byteLength > MAX_BODY_BYTES) throw new AppError("payload_too_large", "Request body too large", 413);

  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    throw bad("Body must be JSON");
  }
  const { id, files, provenance, onBehalfOfId } = (body ?? {}) as { id?: unknown; files?: unknown; provenance?: unknown; onBehalfOfId?: unknown };
  if (typeof id !== "string" || !Array.isArray(files)) throw bad("Body must be { id, files: [{ path, contentBase64 }], provenance, onBehalfOfId? }");
  const bundleFiles = files.map((f: unknown) => {
    const { path, contentBase64 } = (f ?? {}) as { path?: unknown; contentBase64?: unknown };
    if (typeof path !== "string" || typeof contentBase64 !== "string") throw bad("Each file needs path and contentBase64 strings");
    return { path, bytes: decodeBase64(contentBase64) };
  });

  // Set by CI from the merged PR's author (CR-3), next to `provenance` and never inside it: PROVENANCE.json cannot claim an account.
  if (onBehalfOfId !== undefined && !(Number.isSafeInteger(onBehalfOfId) && (onBehalfOfId as number) > 0)) {
    throw bad("onBehalfOfId must be a positive integer (GitHub user id)");
  }
  const result = await ingestSkill(env, { id, files: bundleFiles }, parseProvenance(provenance), (onBehalfOfId as number | undefined) ?? null);
  // One measured test per version (M7); also retries an enqueue that failed on a previous ingest. Skills from the
  // curated import (skills/imported/, ids under imported/) are published unverified and measured as a separate
  // batch through /admin/retest (CR-7), never on ingest.
  if (!result.id.startsWith(IMPORTED_PREFIX)) await enqueueTestIfNew(env, result.id, result.version);
  return Response.json(result);
}
