import { invalidateRegistryCache } from "../hub/registry/cache";
import { embed } from "../hub/search";
import { AppError } from "../lib/errors";
import { parseSkillMd } from "./frontmatter";
import { assertSafePath, buildManifest, type BundleFile } from "./manifest";
import { LICENSE_ALLOWLIST, type Provenance } from "./provenance";

// SEP-2640 limits per skill.
export const MAX_FILES = 512;
export const MAX_BYTES = 16 * 1024 * 1024;
export const ID_RE = /^[a-z0-9-]+(\/[a-z0-9-]+)*$/;

export type Bundle = { id: string; files: BundleFile[] };
export type IngestResult = { id: string; version: string; created: boolean };

export type SkillRow = {
  id: string;
  name: string;
  description: string;
  license: string | null;
  status: "unverified" | "verified";
  has_embodied: 0 | 1;
  current_version: string;
  score_with: number | null;
  score_without: number | null;
  score_model: string | null;
  score_tasks: number | null;
  behaviour_with: number | null;
  behaviour_without: number | null;
  behaviour_model: string | null;
  behaviour_scenarios: number | null;
  behaviour_source: "evals" | "generated" | null;
  on_behalf_of: string;
  on_behalf_of_id: number | null;
  created_by_agent: string | null;
  origin_repo: string | null;
  origin_commit: string | null;
  source_urls: string;
  created_at: string;
  updated_at: string;
};

export type FileRow = { path: string; sha256: string; size: number };

// Also run by the PR pipeline: one set of rules for CI and ingest.
export function validateBundle(bundle: Bundle) {
  if (!ID_RE.test(bundle.id)) throw new AppError("invalid_id", "id must match ^[a-z0-9-]+(/[a-z0-9-]+)*$", 400);
  const seen = new Set<string>();
  let total = 0;
  for (const f of bundle.files) {
    assertSafePath(f.path);
    if (seen.has(f.path)) throw new AppError("invalid_path", `Duplicate file path: ${JSON.stringify(f.path)}`, 400);
    seen.add(f.path);
    total += f.bytes.byteLength;
  }
  if (bundle.files.length > MAX_FILES) throw new AppError("too_many_files", `A skill may have at most ${MAX_FILES} files`, 400);
  if (total > MAX_BYTES) throw new AppError("too_large", "A skill may total at most 16 MiB", 400);

  const skillMd = bundle.files.find((f) => f.path === "SKILL.md");
  if (!skillMd) throw new AppError("invalid_frontmatter", "SKILL.md is missing", 400);
  const meta = parseSkillMd(new TextDecoder().decode(skillMd.bytes));
  if (bundle.id.split("/").pop() !== meta.name) {
    throw new AppError("name_mismatch", `Folder name must equal frontmatter name "${meta.name}"`, 400);
  }
  if (!meta.license || !LICENSE_ALLOWLIST.includes(meta.license)) {
    throw new AppError("license_not_allowed", `license must be one of ${LICENSE_ALLOWLIST.join(", ")} (got ${meta.license ?? "none"})`, 400);
  }
  return meta;
}

// The single write path for skills. Validates everything before writing anything.
// onBehalfOfId: GitHub id of the PR author, from CI only (CR-3); it keys BYOK lookups, the login is display only.
export async function ingestSkill(env: Env, bundle: Bundle, provenance: Provenance, onBehalfOfId: number | null = null): Promise<IngestResult> {
  const meta = validateBundle(bundle);
  const { manifest, json, digest } = await buildManifest(bundle.files);
  const { id } = bundle;

  const owner = await env.DB.prepare("SELECT skill_id FROM skill_versions WHERE digest = ?").bind(digest).first<string>("skill_id");
  if (owner !== null && owner !== id) {
    throw new AppError("duplicate_content", `Identical content is already ingested as "${owner}"`, 400);
  }
  const current = await env.DB.prepare("SELECT current_version FROM skills WHERE id = ?").bind(id).first<string>("current_version");
  if (current === digest) return { id, version: digest, created: false };

  const now = new Date().toISOString();
  const hasEmbodied = bundle.files.some((f) => f.path === "references/embodied.md") ? 1 : 0;
  // Embed before any write: if Workers AI fails, nothing is stored and the ingest can be retried.
  const skillMdText = new TextDecoder().decode(bundle.files.find((f) => f.path === "SKILL.md")!.bytes);
  const values = await embed(env, `${meta.name}\n${meta.description}\n${skillMdText.slice(0, 2000)}`);
  const indexSkill = () =>
    env.VECTORIZE.upsert([
      { id, values, metadata: { status: "unverified", hasEmbodied: hasEmbodied === 1, ...(meta.license ? { license: meta.license } : {}) } },
    ]);
  // A new current version invalidates any measured result: back to unverified, scores cleared.
  const upsertSkill = env.DB.prepare(
    `INSERT INTO skills (id, name, description, license, status, has_embodied, current_version, created_at, updated_at,
                         on_behalf_of, created_by_agent, origin_repo, origin_commit, source_urls, on_behalf_of_id)
     VALUES (?1, ?2, ?3, ?4, 'unverified', ?5, ?6, ?7, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
     ON CONFLICT (id) DO UPDATE SET
       name = excluded.name, description = excluded.description, license = excluded.license,
       has_embodied = excluded.has_embodied, current_version = excluded.current_version, updated_at = excluded.updated_at,
       status = 'unverified', score_with = NULL, score_without = NULL, score_model = NULL, score_tasks = NULL,
       behaviour_with = NULL, behaviour_without = NULL, behaviour_model = NULL, behaviour_scenarios = NULL, behaviour_source = NULL,
       on_behalf_of = excluded.on_behalf_of, created_by_agent = excluded.created_by_agent, origin_repo = excluded.origin_repo,
       origin_commit = excluded.origin_commit, source_urls = excluded.source_urls, on_behalf_of_id = excluded.on_behalf_of_id`,
  ).bind(
    id,
    meta.name,
    meta.description,
    meta.license,
    hasEmbodied,
    digest,
    now,
    provenance.onBehalfOf,
    provenance.createdByAgent ?? null,
    provenance.origin?.repo ?? null,
    provenance.origin?.commit ?? null,
    JSON.stringify(provenance.sources),
    onBehalfOfId,
  );

  // CR-7: per-model scores belong to the version that was current; a new current version starts without any.
  const clearScores = env.DB.prepare("DELETE FROM skill_scores WHERE skill_id = ?").bind(id);

  if (owner === id) {
    // Known version becoming current again: no new files or rows.
    await env.DB.batch([upsertSkill, clearScores]);
    await indexSkill();
    await invalidateRegistryCache(env);
    return { id, version: digest, created: false };
  }

  const bytesByPath = new Map(bundle.files.map((f) => [f.path, f.bytes]));
  const files = manifest.files.map((f) => ({ ...f, sha256: f.digest.slice("sha256:".length), bytes: bytesByPath.get(f.path)! }));
  // R2 first: content-addressed objects are harmless if the D1 write then fails.
  await Promise.all(files.map((f) => env.SKILL_FILES.put(`files/${f.sha256}`, f.bytes)));
  await env.DB.batch([
    upsertSkill,
    clearScores,
    env.DB.prepare("INSERT INTO skill_versions (digest, skill_id, manifest, created_at) VALUES (?, ?, ?, ?)").bind(digest, id, json, now),
    ...files.map((f) =>
      env.DB.prepare("INSERT INTO skill_files (version_digest, path, sha256, size) VALUES (?, ?, ?, ?)").bind(
        digest,
        f.path,
        f.sha256,
        f.size,
      ),
    ),
  ]);
  await indexSkill();
  // M9: registry, server.json and well-known bodies are cached in KV until the catalog changes.
  await invalidateRegistryCache(env);
  return { id, version: digest, created: true };
}

export function getSkill(env: Env, id: string): Promise<SkillRow | null> {
  return env.DB.prepare("SELECT * FROM skills WHERE id = ?").bind(id).first<SkillRow>();
}

export async function getVersionFiles(env: Env, digest: string): Promise<FileRow[]> {
  const { results } = await env.DB.prepare("SELECT path, sha256, size FROM skill_files WHERE version_digest = ? ORDER BY path")
    .bind(digest)
    .all<FileRow>();
  return results;
}
