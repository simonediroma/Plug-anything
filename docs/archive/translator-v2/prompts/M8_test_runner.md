# M8 — Running measured tests (Queues + R2)

## Context
Depends on: M4, M6, M7 complete. Expected state: `core/testing/run-test.js` exporting `runTest` (M4, contract in `docs/spike-M4.md`), `decryptKey` (M6), `conversions`, `consumeTestCredit`, `refundTestCredit` (M7), `pluginScore` (M2).

## Existing modules to read first
1. `core/testing/run-test.js` (M4) and `docs/spike-M4.md` — `runTest` contract
2. `worker/lib/quota.js`, `worker/lib/conversions.js` (M7); `worker/lib/crypto.js` (M6)

## Objective
Start a test for a conversion, run one queue job per component × target through `runTest`, store each result and its report, and expose measured scores and plugin scores.

## Out of scope (do not do)
- The test method itself (prompts, judge) — reuse M4's `runTest`, do not reimplement
- Gallery (M10); UI (M12)

## Acceptance criteria
- [ ] `POST /api/conversions/:id/test` (logged in) consumes one credit (`keyMode: free`) or checks the user has a key for every needed provider (`keyMode: own`), sets status `queued`, sends one message per component × target, returns `202 {runIds}` — Test: `worker/api/tests.test.js`
- [ ] The queue consumer calls `runTest`, writes the `test_runs` row and `reports/<runId>.json` in R2; on all runs finished sets conversion `done` (or `failed` if every run failed) — Test: `worker/tests/consumer.test.js` (runTest mocked)
- [ ] If every run of a free test fails: ⏳ DECISION PENDING (spike-M8-d1) — default refund via `refundTestCredit`
- [ ] `GET /api/conversions/:id/results` → `{status, scores:[ComponentScore kind=measured], pluginScores}` using `pluginScore` from M2
- [ ] Test: `npm test`

## Data contract

| Entity.field | Type | Required | Constraints / validation | Introduced in |
|---|---|---|---|---|
| `test_runs.id` | `TEXT` PK | yes | UUID | this macro |
| `test_runs.conversion_id` | `TEXT` FK → `conversions.id` ON DELETE CASCADE | yes | — | this macro |
| `test_runs.component`, `test_runs.target` | `TEXT` | yes | — | this macro |
| `test_runs.status` | `TEXT` enum `RunStatus { queued, running, done, failed }` | yes | CHECK | this macro |
| `test_runs.score` | `INTEGER` | no | 0..100, null until done | this macro |
| `test_runs.confidence` | `TEXT` enum `Confidence { high, medium, low }` | no | — | M2 (type), this macro (column) |
| `test_runs.fidelity_class` | `TEXT` enum `FidelityClass { a, b, c }` | no | — | M2 (type), this macro (column) |
| `test_runs.cost_usd` | `REAL` | no | actual cost from `runTest` | this macro |
| `test_runs.model` | `TEXT` | no | model id used | this macro |
| `test_runs.report_key` | `TEXT` | no | R2 key | this macro |
| `test_runs.created_at`, `test_runs.finished_at` | `INTEGER` | yes / no | — | this macro |

## Files that will be created or modified
- `migrations/0004_test_runs.sql`
- `worker/lib/test-jobs.js` — `enqueueTests(env, conversionId, {keyMode, userId})` (reused by M10)
- `worker/api/tests.js` — start + results handlers
- `worker/tests/consumer.js` — queue handler
- `worker/index.js` — `queue` export → consumer
- `worker/api/tests.test.js`, `worker/tests/consumer.test.js`

## Doubt-Driven Review — run before writing code
Apply `CLAUDE.md` §6:
- Queues vs Workflows — default: Queues, `max_retries = 2`, dead-letter → run `failed`.
- Where the punch card comes from in the job — default: re-parse the file map at `conversions.source_key` (R2) and call `convert`, not unzip the download.
- Decrypted keys — default: decrypted inside the consumer per message, never put in the queue message.

## Implementation — TDD
Write the failing test → implement → refactor.

## API Contract
- `POST /api/conversions/:id/test` — logged in, owner of the conversion — `202`
  - Request: `{"keyMode":"free"}` or `{"keyMode":"own"}` · Response: `{"runIds":["…"]}`
  - Errors: `401`, `402 no-credits`, `404`, `409 already-tested`, `422 missing-key:<provider>`
- `GET /api/conversions/:id/results` — public for gallery conversions, else owner — `200` as above · Errors: `404`

## Pre-PR Gate
Apply `CLAUDE.md` §8 (5-axis review). Security checklist mandatory: yes.
- [ ] Queue messages contain ids only (no keys, no file contents)
- [ ] Reports in R2 contain no API keys or auth headers

## Notes for Claude Code
- `kind: "measured"` on every score this macro returns.
