# M7 — Conversion API, downloads and free quota

## Context
Depends on: M2, M5 complete. Expected state: `core/` convert/analyze/estimateCost, router, `requireUser`, `users` table.

## Existing modules to read first
1. `core/parse.js`, `core/convert.js`, `core/analyze.js` (M1-M2)
2. `prototype/index.html` — GitHub tree + raw loading, zip writer
3. `worker/lib/router.js`, `worker/lib/ratelimit.js` (M5)

## Objective
Expose conversion as an API: load the source (GitHub, paste, uploaded files), return the static preview and cost, store the punch cards in R2 for download, count downloads, and own the free-test quota logic M8 will consume.

## Out of scope (do not do)
- Running tests (M8); Stripe (M9) — but `users.paid_credits` is born here
- UI (M11)

## Acceptance criteria
- [ ] `POST /api/convert` for `github`, `paste`, `files` sources returns `{conversionId, components, scores, cost, warnings}`; native target ids → `400 native-target` with a pointer to the standard — Test: `worker/api/convert.test.js` (GitHub mocked)
- [ ] `GET /api/conversions/:id/download?target=` streams a zip from R2 (`punchcards/<id>/<target>.zip`) and inserts one `downloads` row
- [ ] `consumeTestCredit(env, userId, estUsd)` uses free credits first (`FREE_TESTED_CONVERSIONS` ⏳ DECISION PENDING (spike-M7-d1)), refuses free use when `estUsd > FREE_COST_CAP_USD` (⏳ DECISION PENDING (spike-M7-d2)), then `paid_credits`, else `402 no-credits` — Test: `worker/lib/quota.test.js`
- [ ] `GET /api/quota` → `{freeTotal, freeUsed, paidCredits}`; `GET /api/targets` → `{targets, native}`
- [ ] Test: `npm test`

## Data contract

| Entity.field | Type | Required | Constraints / validation | Introduced in |
|---|---|---|---|---|
| `conversions.id` | `TEXT` PK | yes | UUID | this macro |
| `conversions.user_id` | `TEXT` FK → `users.id` ON DELETE SET NULL | no | null = anonymous | this macro |
| `conversions.source_type` | `TEXT` enum `SourceType { github, paste, files }` | yes | CHECK | this macro |
| `conversions.source_ref` | `TEXT` | no | `owner/repo[@ref][/subdir]` for github, else null | this macro |
| `conversions.source_key` | `TEXT` | yes | R2 key `sources/<id>.json` holding the loaded file map (needed by M8 to regenerate punch cards) | this macro |
| `conversions.targets` | `TEXT` JSON `string[]` | yes | ids from `targets/` | this macro |
| `conversions.est_cost_usd` | `REAL` | yes | from `estimateCost`, sum over targets | this macro |
| `conversions.status` | `TEXT` enum `ConversionStatus { estimated, queued, running, done, failed }` | yes | M7 writes `estimated`; M8 the rest | this macro |
| `conversions.free_test` | `INTEGER` 0/1 | yes | set by `consumeTestCredit` | this macro |
| `conversions.created_at` | `INTEGER` | yes | — | this macro |
| `downloads.id` | `TEXT` PK | yes | UUID | this macro |
| `downloads.conversion_id` | `TEXT` FK → `conversions.id` ON DELETE SET NULL | no | — | this macro |
| `downloads.target` | `TEXT` | yes | target id | this macro |
| `downloads.origin` | `TEXT` enum `DownloadOrigin { site, gallery }` | yes | from query `origin` | this macro |
| `downloads.created_at` | `INTEGER` | yes | — | this macro |
| `users.paid_credits` | `INTEGER` | yes | DEFAULT 0, ≥ 0 | this macro |

## Files that will be created or modified
- `migrations/0003_conversions.sql`
- `core/zip.js` — store-only zip writer with CRC32 (shared with the site)
- `worker/lib/github.js` — `fetchRepoFiles(env, ref)`: git trees API + raw, `GITHUB_TOKEN`, text files only, ≤ 300 files, ≤ 2 MB, KV cache 1 h
- `worker/lib/quota.js` — `consumeTestCredit`, `refundTestCredit`, `quotaOf`
- `worker/lib/conversions.js` — `createConversion(env, {userId, source, targets})` (reused by M10)
- `worker/api/convert.js`, `worker/api/quota.js`, `worker/api/targets.js`
- `worker/index.js`; tests `worker/api/convert.test.js`, `worker/lib/quota.test.js`, `core/zip.test.js`

## Doubt-Driven Review — run before writing code
Apply `CLAUDE.md` §6:
- Credit accounting — default: counted per conversion test request (not per component × target), in one D1 batch with the status update.
- Anonymous conversions — default: allowed, rate-limited 20/hour per IP; tests require login.
- `files` payload — default: JSON `{path: text}`, max 2 MB, binaries rejected client-side and server-side.

## Implementation — TDD
Write the failing test → implement → refactor.

## API Contract
- `POST /api/convert` — public — `201`
  - Request: `{"source":{"type":"github","ref":"owner/repo@main/skills"},"targets":["chatgpt","api"]}` (`paste`: `{"type":"paste","text":"…"}`; `files`: `{"type":"files","files":{"SKILL.md":"…"}}`)
  - Response: `{"conversionId","components":[{name,kind}],"scores":[ComponentScore],"pluginScores":{target:Score},"cost":CostEstimate,"warnings":[]}`
  - Errors: `400 invalid-source | unknown-target | native-target | too-large`, `404 repo-not-found`, `429 rate-limited`
- `GET /api/conversions/:id/download?target=&origin=` — public — `200 application/zip` · Errors: `404`
- `GET /api/quota` — logged in — `200 {"freeTotal","freeUsed","paidCredits"}`
- `GET /api/targets` — public — `200 {"targets":[Target],"native":[…]}`

## Pre-PR Gate
Apply `CLAUDE.md` §8 (5-axis review). Security checklist mandatory: yes.
- [ ] GitHub ref validated with `^[\w.-]+/[\w.-]+(@[\w./-]+)?$` before any fetch (no SSRF via ref)
- [ ] Zip entry names sanitized (no `..`, no absolute paths)

## Notes for Claude Code
- Free credits are consumed only by M8; M7 only implements and tests the function.
