# M1 — Catalog ingest: skill folders → D1 + R2

## Context
Depends on: M0 complete. Expected state: router, error format, Vitest running.

## Existing modules to read first
1. `worker/src/lib/router.ts` — route registration and error pattern
2. `docs/archive/translator-v2/pluganything.py` — the prototype's SKILL.md frontmatter parser and link handling (ideas only, never import)

## Objective
Turn a skill folder into a stored, content-addressed version: parse and validate `SKILL.md` frontmatter, compute the SEP-2640 manifest, store files in R2 by sha256 and rows in D1, through an authenticated admin endpoint fed by a local/CI script.

## Out of scope (do not do)
- License allowlist, provenance, PR checks (M5); embeddings (M3); serving over MCP (M2)
- Any public route

## Acceptance criteria
- [ ] `npm run ingest -- skills/<id>` posts the bundle to `POST /admin/ingest`; without `Authorization: Bearer $INGEST_TOKEN` → `401` (test)
- [ ] A skill whose folder name ≠ frontmatter `name`, or with >512 files or >16 MiB → `400` with the reason; nothing written (test)
- [ ] Ingesting the same content twice creates one version (same digest); changing one byte creates a new version and moves `current_version` (test)
- [ ] R2 holds each file once under `files/<sha256>`; `skill_files` lists every path with digest and size (test)
- [ ] Test: `npm test` · Build: `npm run typecheck`

## Data contract
| Entity.field | Type | Required | Constraints / validation | Introduced in |
|---|---|---|---|---|
| `skills.id` | `TEXT PK` | yes | `^[a-z0-9-]+(/[a-z0-9-]+)*$`, last segment = `name` | this macro |
| `skills.name` | `TEXT` | yes | Agent Skills `name` rules (lowercase, hyphens, ≤64) | this macro |
| `skills.description` | `TEXT` | yes | ≤1024 chars | this macro |
| `skills.license` | `TEXT NULL` | no | as declared in frontmatter (SPDX expected; enforced in M5) | this macro |
| `skills.status` | `TEXT CHECK IN ('unverified','verified')` | yes | default `unverified` | this macro |
| `skills.has_embodied` | `INTEGER 0/1` | yes | 1 if `references/embodied.md` exists | this macro |
| `skills.current_version` | `TEXT` FK → `skill_versions.digest` | yes | — | this macro |
| `skills.score_with`, `skills.score_without` | `INTEGER NULL` | no | 0-100, written only by M7 | this macro |
| `skills.score_model` | `TEXT NULL` | no | written only by M7 | this macro |
| `skills.score_tasks` | `INTEGER NULL` | no | written only by M7 | this macro |
| `skills.created_at`, `updated_at` | `TEXT` ISO-8601 | yes | — | this macro |
| `skill_versions.digest` | `TEXT PK` | yes | `sha256:<hex>` of the canonical manifest JSON | this macro |
| `skill_versions.skill_id` | `TEXT` FK → `skills.id` ON DELETE RESTRICT | yes | — | this macro |
| `skill_versions.manifest` | `TEXT` JSON `{files:[{path,digest,size}]}` | yes | paths sorted | this macro |
| `skill_files (version_digest, path)` | PK; `sha256 TEXT`, `size INTEGER` | yes | path relative, no `..` | this macro |

## Files that will be created or modified
- `migrations/0001_catalog.sql`
- `worker/src/catalog/frontmatter.ts` — parse + validate SKILL.md frontmatter
- `worker/src/catalog/manifest.ts` — canonical manifest + digest
- `worker/src/catalog/store.ts` — `ingestSkill(bundle, provenance?)`, `getSkill(id)`, `getVersionFiles(digest)`
- `worker/src/catalog/admin.ts` — `POST /admin/ingest` handler
- `scripts/ingest.ts` — reads one or more roots (`skills/`, `meta-skill/`), builds bundles, posts them
- `wrangler.toml` — bindings `DB`, `SKILL_FILES`
- `worker/test/catalog.test.ts`

## Doubt-Driven Review — run before writing code
- Bundle transport: JSON with base64 files, ≤16 MiB per skill — default: yes. Changes only if the Workers request size limit is hit.
- Version id = digest of the canonical manifest (not a counter) — default: yes, it matches SEP-2640 digest-bound approval.

## API Contract
- `POST /admin/ingest` — roles: holder of `INGEST_TOKEN` — success: `200`
  - Request: `{ "id": "cooking/fry-an-egg", "files": [{ "path": "SKILL.md", "contentBase64": "..." }] }`
  - Response: `{ "id": "...", "version": "sha256:...", "created": true }`
  - Errors: `401` missing/wrong token, `400` invalid frontmatter/limits/path, `413` body too large

## Implementation — TDD
Write the failing test → implement → refactor.

## Pre-PR Gate
Apply `CLAUDE.md` §8. Security checklist mandatory: yes — endpoint + user-provided files.
- [ ] Token compared in constant time; token never logged
- [ ] Paths with `..`, absolute paths or backslashes rejected

## Notes for Claude Code
- `ingestSkill` is the single write path for skills: M3 (embeddings) and M5 (provenance) extend it, never duplicate it.
