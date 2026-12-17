# M10 — Gallery: crawler, requests, listing

## Context
Depends on: M8 complete. Expected state: `createConversion` (M7), `enqueueTests` (M8), `test_runs`, `fetchRepoFiles` (M7).

## Existing modules to read first
1. `prototype/scripts/gallery.py`, `prototype/github-workflows/gallery-crawl.yml` — search queries, ranking
2. `worker/lib/conversions.js` (M7), `worker/lib/test-jobs.js` (M8)

## Objective
Fill the gallery with public skill/plugin repos (weekly crawl + user requests), test them with project keys within a budget, and list only entries with measured scores.

## Out of scope (do not do)
- Gallery UI (M13); storing any third-party file content (only metadata and results)

## Acceptance criteria
- [ ] `scheduled` (cron `17 5 * * 1`) searches GitHub for public repos with skills/plugins, ranks by stars + 2×forks with push ≤ 120 days, and enqueues the top N within the weekly budget: ⏳ DECISION PENDING (spike-M10-d1) — Test: `worker/gallery/crawler.test.js` (GitHub mocked)
- [ ] `POST /api/gallery/requests {repo}` (public, 5/hour per IP) adds a `requested` entry; private or missing repo → `404`
- [ ] When a gallery conversion's tests finish, the entry gets `plugin_scores` and `status = listed`
- [ ] `GET /api/gallery?q=&target=` returns only `listed` entries (text search on name + description) — Test: `worker/api/gallery.test.js`
- [ ] Test: `npm test`

## Data contract

| Entity.field | Type | Required | Constraints / validation | Introduced in |
|---|---|---|---|---|
| `gallery_entries.repo` | `TEXT` PK | yes | `owner/repo`, public only | this macro |
| `gallery_entries.description` | `TEXT` | no | GitHub description, ≤ 300 chars | this macro |
| `gallery_entries.stars`, `.forks` | `INTEGER` | yes | — | this macro |
| `gallery_entries.license` | `TEXT` | no | SPDX id | this macro |
| `gallery_entries.components` | `INTEGER` | yes | count from parse | this macro |
| `gallery_entries.last_push` | `INTEGER` | yes | unix seconds | this macro |
| `gallery_entries.conversion_id` | `TEXT` FK → `conversions.id` ON DELETE SET NULL | no | latest tested conversion | this macro |
| `gallery_entries.plugin_scores` | `TEXT` JSON `{target: Score}` | no | measured only | this macro |
| `gallery_entries.source` | `TEXT` enum `GallerySource { crawl, request }` | yes | — | this macro |
| `gallery_entries.status` | `TEXT` enum `GalleryStatus { requested, testing, listed, failed }` | yes | — | this macro |
| `gallery_entries.updated_at` | `INTEGER` | yes | — | this macro |

## Files that will be created or modified
- `migrations/0006_gallery.sql`
- `worker/gallery/crawler.js` — search, rank, enqueue
- `worker/api/gallery.js` — requests + listing
- `worker/tests/consumer.js` — on conversion done, update linked gallery entry (call a function exported by `worker/gallery/crawler.js`)
- `worker/index.js` — `scheduled` export; `wrangler.toml` cron
- `worker/gallery/crawler.test.js`, `worker/api/gallery.test.js`

## Implementation — TDD
Write the failing test → implement → refactor.

## API Contract
- `POST /api/gallery/requests` — public — `202`
  - Request: `{"repo":"owner/repo"}` · Response: `{"repo":"owner/repo","status":"requested"}`
  - Errors: `400 invalid-repo`, `404 repo-not-found`, `409 already-listed`, `429`
- `GET /api/gallery?q=brief&target=chatgpt` — public — `200 [{"repo","description","stars","license","components","pluginScores","conversionId"}]`

## Pre-PR Gate
Apply `CLAUDE.md` §8 (5-axis review). Security checklist mandatory: yes.
- [ ] Gallery tests run with project keys and `keyMode: "project"` path in `enqueueTests` — never with a user's key

## Notes for Claude Code
- `enqueueTests` needs a third key mode `project` (project env keys, no credit consumed): add it in this macro, keeping M8's tests green.
