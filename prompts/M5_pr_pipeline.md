# M5 — PR pipeline: format, limits, license, provenance → "unverified"

## Context
Depends on: M1 complete. Expected state: `ingestSkill` and `scripts/ingest.ts` exist.

## Existing modules to read first
1. `worker/src/catalog/frontmatter.ts`, `manifest.ts`, `store.ts`
2. `scripts/ingest.ts`

## Objective
Every PR that touches `skills/**` runs checks in GitHub Actions; on merge to `main` the changed skills are ingested with their provenance and published as "unverified".

## Out of scope (do not do)
- Plagiarism and injection/script scan (M6); measured tests (M7)
- Deploy workflow (M12)

## Acceptance criteria
- [ ] `npm run pipeline -- skills/<id>` fails with a readable reason on: invalid frontmatter, folder ≠ `name`, >512 files / >16 MiB, missing or malformed `PROVENANCE.json`, license not in the allowlist (tests with fixtures in `pipeline/test/fixtures/`)
- [ ] Conversions (`origin.repo` set) read the license from the origin repo's LICENSE at `origin.commit`; mismatch with frontmatter → fail (test with mocked fetch)
- [ ] `.github/workflows/pr-checks.yml` runs the pipeline on changed skill folders and `skills-ref validate` on each
- [ ] On merge to `main`, `ingest.yml` ingests changed skills with provenance; rows get `on_behalf_of` = PR author login (test on `ingestSkill` with provenance)
- [ ] Test: `npm test` · Build: `npm run typecheck`

## Data contract
| Entity.field | Type | Required | Constraints / validation | Introduced in |
|---|---|---|---|---|
| `skills.on_behalf_of` | `TEXT` | yes | GitHub login of the responsible person | this macro (migration backfills `'simonediroma'` for seed rows) |
| `skills.created_by_agent` | `TEXT NULL` | no | free text, ≤100 | this macro |
| `skills.origin_repo` | `TEXT NULL` | no | `owner/repo` | this macro |
| `skills.origin_commit` | `TEXT NULL` | no | 40-hex sha | this macro |
| `skills.source_urls` | `TEXT` JSON array | yes | http/https only, default `[]` | this macro |
| License allowlist | `enum { MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, CC-BY-4.0, CC0-1.0 }` | — | SPDX ids | this macro |
| `PROVENANCE.json` | `{ onBehalfOf, createdByAgent?, sources: string[], origin?: {repo, commit} }` | yes | validated by the pipeline | this macro |

## Files that will be created or modified
- `migrations/0002_provenance.sql`
- `pipeline/checks.ts` — format, limits, provenance, license
- `pipeline/cli.ts` — `npm run pipeline`
- `pipeline/test/checks.test.ts` + `pipeline/test/fixtures/`
- `worker/src/catalog/store.ts` — `ingestSkill(bundle, provenance)` persists provenance
- `.github/workflows/pr-checks.yml`, `.github/workflows/ingest.yml`
- `skills/README.md` — how to submit a skill (folder layout, PROVENANCE.json, licenses)

## Doubt-Driven Review — run before writing code
- `on_behalf_of` taken from the PR author in CI, not from the file — default: CI value wins; a mismatch with `PROVENANCE.json` fails the check.
- Fork PRs have no secrets — default: checks need none; ingest runs only on `push` to `main`.

## Implementation — TDD
Write the failing test → implement → refactor.

## Pre-PR Gate
Apply `CLAUDE.md` §8. Security checklist mandatory: yes — untrusted files from PRs.
- [ ] Workflows on `pull_request` never use secrets or `pull_request_target`
- [ ] Skill content is never executed by the pipeline

## Notes for Claude Code
- `ingest.yml` needs a deployed Worker (`APP_URL`, `INGEST_TOKEN` secrets): until M12 it must skip with a notice when the secrets are absent, not fail.
- Allowed values per spec §9: permissive only in v1; copyleft is a later change to the allowlist, not a flag.
