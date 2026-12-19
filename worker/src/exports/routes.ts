import { getSkill, getVersionFiles } from "../catalog/store";
import { ownerIdForName } from "../hub/registry/registry-api";
import { AppError } from "../lib/errors";
import { enforceRateLimit } from "../lib/ratelimit";
import type { Params, Route } from "../lib/router";
import { exportSkill, FORMATS, isFormat } from "./index";

const RATE_LIMIT_PER_MINUTE = 60;
const CACHE_CONTROL = "public, max-age=300, s-maxage=86400";

// Labels for the skill page and its Markdown twin, in FORMATS order.
export const FORMAT_LABELS: Record<(typeof FORMATS)[number], string> = {
  cursor: "Cursor rule",
  copilot: "Copilot instructions",
  "agents-md": "AGENTS.md entry",
  "system-prompt": "System prompt",
};
export const exportPath = (id: string, format: string) => `/skills/${id}/export/${format}`;

// Header values must be ASCII on one line; manifest paths in warnings are data, never trusted.
const headerSafe = (s: string) => s.replace(/[^\x20-\x7e]/g, "?").slice(0, 1000);

// GET /skills/:id+/export/:format (M15, CR-7): derived text, generated from the stored current version on a cache
// miss. The edge cache key carries the version digest, so a new version never serves an old export.
async function exportHandler(request: Request, env: Env, params: Params): Promise<Response> {
  const id = params.id!;
  const format = params.format!;
  if (!isFormat(format)) throw new AppError("invalid_request", `Unknown export format; use one of ${FORMATS.join(", ")}`, 400);
  const row = await getSkill(env, id);
  if (!row) throw new AppError("not_found", `No skill with id ${JSON.stringify(id)}`, 404);

  const key = new URL(`/__export/${row.current_version}/${format}`, env.APP_URL);
  const hit = await caches.default.match(key);
  if (hit) return hit;
  await enforceRateLimit(env.CACHE, `export:${request.headers.get("cf-connecting-ip") ?? "unknown"}`, RATE_LIMIT_PER_MINUTE);

  // Files only through the stored manifest and their digests (lesson M2): a request path never becomes an R2 key.
  const files = await getVersionFiles(env, row.current_version);
  const skillMdRow = files.find((f) => f.path === "SKILL.md");
  const obj = skillMdRow ? await env.SKILL_FILES.get(`files/${skillMdRow.sha256}`) : null;
  if (!obj) throw new AppError("not_found", "Skill content unavailable", 404);
  // Support files are served at /.well-known/agent-skills/<name>/ only for the skill that owns the name (M9).
  const owns = (await ownerIdForName(env, row.name)) === row.id;
  const out = exportSkill(
    {
      id: row.id,
      name: row.name,
      description: row.description,
      version: row.current_version,
      skillMd: await obj.text(),
      files: new Set(files.map((f) => f.path)),
      fileBase: owns ? `${env.APP_URL}/.well-known/agent-skills/${row.name}/` : null,
      skillUrl: `${env.APP_URL}/skills/${row.id}`,
    },
    format,
  );
  const filename = out.path.split("/").pop()!;
  const res = new Response(out.text, {
    headers: {
      "content-type": out.contentType,
      "content-disposition": `attachment; filename="${filename}"`,
      "x-content-type-options": "nosniff",
      // Untrusted skill text: never rendered by a browser even if opened directly.
      "content-security-policy": "default-src 'none'; sandbox",
      "cache-control": CACHE_CONTROL,
      ...(out.warnings.length ? { "x-export-warnings": headerSafe(out.warnings.join("; ")) } : {}),
    },
  });
  await caches.default.put(key, res.clone());
  return res;
}

// Before the site's /skills/:id+ page route, which would otherwise match these paths.
export const routes: Route[] = [{ method: "GET", path: "/skills/:id+/export/:format", handler: exportHandler }];
