import { getSkill, getVersionFiles, type SkillRow } from "../catalog/store";
import { ownerIdForName } from "../hub/registry/registry-api";
import { isCompany } from "../lib/access";
import { AppError } from "../lib/errors";
import { enforceRateLimit } from "../lib/ratelimit";
import type { Params, Route } from "../lib/router";
import { exportSkill, FORMATS, isFormat, type ExportSource } from "./index";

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
// The docs section that says where each export goes (heading in docs/site/connect.md).
export const EXPORTS_DOCS = "/docs/connect#use-a-skill-in-hosts-without-mcp-skills";

// The current version of a skill as an export reads it, or null when its stored SKILL.md is missing. Shared by this
// route and the hub's `fetch` with a format (M18), so both give the same bytes.
export async function exportSource(env: Env, row: SkillRow): Promise<ExportSource | null> {
  // Files only through the stored manifest and their digests (lesson M2): a request path never becomes an R2 key.
  const files = await getVersionFiles(env, row.current_version);
  const skillMdRow = files.find((f) => f.path === "SKILL.md");
  const obj = skillMdRow ? await env.SKILL_FILES.get(`files/${skillMdRow.sha256}`) : null;
  if (!obj) return null;
  // Support files are served at /.well-known/agent-skills/<name>/ only for the skill that owns the name (M9).
  const owns = (await ownerIdForName(env, row.name)) === row.id;
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    version: row.current_version,
    skillMd: await obj.text(),
    files: new Set(files.map((f) => f.path)),
    fileBase: owns ? `${env.APP_URL}/.well-known/agent-skills/${row.name}/` : null,
    skillUrl: `${env.APP_URL}/skills/${row.id}`,
  };
}

// GET /skills/:id+/export/:format (M15, CR-7): derived text, generated from the stored current version on a cache
// miss. The edge cache key carries the version digest, so a new version never serves an old export.
async function exportHandler(request: Request, env: Env, params: Params): Promise<Response> {
  const id = params.id!;
  const format = params.format!;
  if (!isFormat(format)) throw new AppError("invalid_request", `Unknown export format; use one of ${FORMATS.join(", ")}`, 400);
  const row = await getSkill(env, id);
  if (!row) throw new AppError("not_found", `No skill with id ${JSON.stringify(id)}`, 404);

  // A company instance (M22) never uses the shared edge cache.
  const edge = isCompany(env) ? null : caches.default;
  const key = new URL(`/__export/${row.current_version}/${format}`, env.APP_URL);
  const hit = await edge?.match(key);
  if (hit) return hit;
  await enforceRateLimit(env.CACHE, `export:${request.headers.get("cf-connecting-ip") ?? "unknown"}`, RATE_LIMIT_PER_MINUTE);

  const source = await exportSource(env, row);
  // The skill exists but its stored file is missing: an internal inconsistency, not a missing skill.
  if (!source) throw new AppError("internal", "Skill content unavailable", 500);
  const out = exportSkill(source, format);
  const res = new Response(out.text, {
    headers: {
      "content-type": out.contentType,
      "content-disposition": `attachment; filename="${out.filename}"`,
      "x-content-type-options": "nosniff",
      // Untrusted skill text: never rendered by a browser even if opened directly.
      "content-security-policy": "default-src 'none'; sandbox",
      "cache-control": CACHE_CONTROL,
      // Codes only: messages quote skill text, which stays inside the file (comments), never in a header.
      ...(out.warnings.length ? { "x-export-warnings": [...new Set(out.warnings.map((w) => w.code))].join(", ") } : {}),
    },
  });
  await edge?.put(key, res.clone());
  return res;
}

// Before the site's /skills/:id+ page route, which would otherwise match these paths.
export const routes: Route[] = [{ method: "GET", path: "/skills/:id+/export/:format", handler: exportHandler }];
