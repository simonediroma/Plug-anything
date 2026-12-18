# M13 — Curated import of open-source skills

## Context
Depends on: M0–M12 complete and live (CR-4, 2026-12-18). Expected state: PR pipeline (M5) and scan (M6) gate every skill PR; `main` requires the `skills` check and the `PR scan` status; ingest runs after deploy and attributes each skill per folder (`pipeline/skill-author.sh`); measured tests (M7) run on the project key within the $20/month cap; contributor keys are keyed by GitHub id (CR-3).

## Existing modules to read first
1. `docs/change-requests.md` — CR-4 (the decisions below come from it)
2. `pipeline/checks.ts`, `pipeline/cli.ts`, `pipeline/changed-skills.sh`, `pipeline/skill-author.sh` (M5, CR-3)
3. `worker/src/catalog/provenance.ts` (`parseProvenance`, origin repo/commit) and `worker/src/catalog/manifest.ts` (`validateBundle`, license allowlist)
4. `.github/workflows/pr-checks.yml`, `pr-scan.yml`, `ingest.yml`, `deploy.yml`
5. `worker/src/site/skill-page.ts` (UI-1: already renders `origin_repo` / `origin_commit`)

## Objective
A weekly GitHub Actions job imports Agent Skills from a curated list of source repositories and opens PRs that go through the unchanged pipeline and are auto-merged only when the required checks are green.

## Out of scope (do not do)
- Open-ended search for `SKILL.md` on GitHub: sources come only from the curated list
- Re-sync of upstream changes to already imported skills (out of v1, CR-4)
- Embodied skills (human review required): excluded and reported
- Any new submission tool or endpoint: imports are ordinary PRs
- BYOK for imported skills: tests run on the project key within the cap

## Acceptance criteria
- [ ] Source list is a file in the repo (`pipeline/import/sources.json`, validated: `owner/repo` and optional subdirectory, no URLs with credentials); adding a source = one PR (test)
- [ ] For each candidate the importer reads `LICENSE`/`LICENSE.md`/`LICENSE.txt` at the origin commit and keeps only the v1 allowlist (MIT, Apache-2.0, BSD, CC-BY, CC0), reusing M5's detection — never a second license check (test)
- [ ] Discarded candidates are reported with a reason: `license`, `duplicate_content` (same version digest as an ingested or already imported skill), `name_taken` (Agent Skills `name` already used in `skills/` or `meta-skill/`), `embodied`, `invalid` (fails `validateBundle`) (test per reason)
- [ ] Ranking by popularity: stars + 2×forks, only sources pushed within 120 days count as recent (lessons: popularity proxy) (test)
- [ ] Converted folders land in `skills/imported/<owner>/<name>/` and pass `npm run pipeline` unchanged; the pipeline accepts skills under `skills/imported/` (test)
- [ ] `PROVENANCE.json` always cites origin repository and commit (`origin.repo`, `origin.commit`), `onBehalfOf` = the importer GitHub App's bot login (e.g. `pluganything-importer[bot]`), `createdByAgent: "importer"`; attribution from the source kept (test)
- [ ] At most 100 skills per weekly run, PRs in batches of 10–20 skills; idempotent: never re-imports a skill already in the catalog or already in an open import PR (test)
- [ ] Auto-merge only when `skills` and `PR scan` are green (GitHub auto-merge on the PR, never a direct push to `main`)
- [ ] Imported skills are ingested **without** `onBehalfOfId` (no BYOK billing, CR-4 decision 9): `ingest.yml` sends no id for folders under `skills/imported/` (test of the attribution step)
- [ ] Job summary: candidates found, discarded by reason, PRs opened, skills per PR, estimated scan/test cost against the $20 cap
- [ ] UI-1: the skill page shows the origin repository and commit for imported skills (test)
- [ ] Test: `npm test` · Build: `npm run typecheck` · `actionlint` clean

## Data contract
No D1 changes expected (origin repo/commit already stored by M5). If one is needed, add a new migration; never edit a merged one.

## Files that will be created or modified
- `pipeline/import/sources.json`, `pipeline/import/*.ts` (fetch at commit, license, ranking, conversion, batching), `pipeline/test/import.test.ts` + fixtures
- `.github/workflows/import.yml` — weekly schedule + manual dispatch
- `.github/workflows/ingest.yml` / `pipeline/skill-author.sh` — no id for `skills/imported/`
- `pipeline/checks.ts` — accept `skills/imported/<owner>/<name>` ids if needed
- `worker/test/site.test.ts` — origin shown for an imported skill
- `docs/deploy-setup.md` — new secret(s), auto-merge setting

## Doubt-Driven Review — run before writing code
Apply `CLAUDE.md` §6 (HIGH: untrusted third-party content, workflows with write tokens).
- CLAIM: a PR opened by the workflow triggers the required checks. DOUBT: PRs created with `GITHUB_TOKEN` do not trigger other workflows, so `skills`/`PR scan` never run and auto-merge waits forever. RECONCILE (owner decision 2026-12-18): a dedicated **GitHub App** opens the PRs with a short-lived installation token (App id + private key as Actions secrets, `actions/create-github-app-token`); the owner creates and installs the App, document the steps in `docs/deploy-setup.md`; GitHub "Allow auto-merge" must be on.
- CLAIM: existing login checks accept the importer. DOUBT: the App's author login ends in `[bot]`, which the login validation (`LOGIN_RE`, `parseProvenance`, pr-checks `onBehalfOf` = PR author) may reject. RECONCILE: accept exactly the configured importer bot login where needed, nothing broader; tests for both a human login and the bot.
- CLAIM: source repositories are only read. DOUBT: archives can carry symlinks, huge files, path traversal, scripts. RECONCILE: fetch files through the API at a pinned commit as data, reject symlinks and paths outside the skill folder, enforce SEP-2640 limits before writing, never execute or install anything from a source.
- CLAIM: popularity ranking cannot be gamed. DOUBT: stars can be bought. RECONCILE: sources are curated by PR; ranking only orders candidates inside that list.

## Pre-PR Gate
Apply `CLAUDE.md` §8. Security checklist mandatory: yes — untrusted third-party content, write tokens in workflows. Never `pull_request_target`; untrusted values only through `env:`; the importer never runs source code.

## Notes for Claude Code
- Reuse M5's license detection, `validateBundle` and `parseProvenance`: one rule set for CI, ingest and import (lessons M5).
- The importer must work with an empty source list (job summary says so).
