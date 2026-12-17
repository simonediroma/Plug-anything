# M7 — Measured tests → "verified"

## Context
Depends on: M5 complete. Expected state: merged skills ingested as "unverified" with provenance.

## Existing modules to read first
1. `docs/archive/translator-v2/docs/spike-M4.md` — the test method (3 tasks + assertions + judge, with vs. without)
2. `worker/src/catalog/store.ts`
3. `.github/workflows/ingest.yml`

## Objective
After ingest, enqueue a measured test per new version; a queue consumer runs the M4 method on the declared model, stores the run, and sets the skill to "verified" with its scores — within the global monthly cap.

## Out of scope (do not do)
- Contributor keys (M8): this macro uses only project keys (`key_mode = 'project'`)
- Embodied testing in a simulator (outside v1)

## Acceptance criteria
- [ ] A skill without `evals/evals.json` gets a test plan generated from its description (3 tasks with assertions), stored next to the run (test with mocked LLM)
- [ ] Each task runs with and without the skill on the reference model `TEST_MODEL` (default `claude-haiku-5-5`, Anthropic API) — or, for BYOK runs (M8), the contributor's chosen model; `score_with`/`score_without` = % assertions passed, judged by an LLM judge (test with mocked LLM)
- [ ] On success the skill becomes `verified` with `score_*`, `score_model`, `score_tasks` set; on failure it stays `unverified` and the run is `failed` (test)
- [ ] If this month's spend + estimated cost > `TEST_MONTHLY_CAP_USD` (20), the run is `deferred_cap` and retried next month (test)
- [ ] Test: `npm test` · Build: `npm run typecheck`

## Data contract
| Entity.field | Type | Required | Constraints / validation | Introduced in |
|---|---|---|---|---|
| `test_runs.id` | `TEXT PK` (uuid) | yes | — | this macro |
| `test_runs.skill_id` | `TEXT` FK → `skills.id` ON DELETE RESTRICT | yes | — | this macro |
| `test_runs.version_digest` | `TEXT` FK → `skill_versions.digest` | yes | — | this macro |
| `test_runs.model` | `TEXT` | yes | provider/model id | this macro |
| `test_runs.key_mode` | `TEXT CHECK IN ('project','byok')` | yes | `project` here; `byok` from M8 | this macro |
| `test_runs.status` | `TEXT CHECK IN ('queued','running','done','failed','deferred_cap')` | yes | — | this macro |
| `test_runs.score_with`, `score_without` | `INTEGER NULL` | no | 0-100 | this macro |
| `test_runs.cost_usd` | `REAL` | yes | ≥ 0, actual from provider usage | this macro |
| `test_runs.plan` | `TEXT` JSON | yes | tasks + assertions used | this macro |
| `test_runs.created_at` | `TEXT` ISO-8601 | yes | — | this macro |
| `skills.score_*`, `skills.status` | see M1 | — | written here only | M1 |

## Files that will be created or modified
- `migrations/0003_test_runs.sql`
- `worker/src/tests/plan.ts`, `run.ts`, `judge.ts`, `consumer.ts`, `budget.ts`
- `worker/src/lib/llm.ts` — provider calls via `fetch`, no SDKs
- `worker/src/index.ts` — `queue` handler
- `worker/src/catalog/admin.ts` — `POST /admin/ingest` enqueues a job for new versions
- `wrangler.toml` — queue `test-jobs` producer + consumer, vars `TEST_MONTHLY_CAP_USD = "20"`, `TEST_MODEL = "claude-haiku-5-5"`
- `worker/test/tests.test.ts`

## Doubt-Driven Review — run before writing code
- Spend = sum of `test_runs.cost_usd` for the current UTC month — default: yes (no separate counter to drift).
- Judge model = the same declared model — default: yes (spike-M7-d1 chose one reference model).

## Implementation — TDD
Write the failing test → implement → refactor.

## Pre-PR Gate
Apply `CLAUDE.md` §8. Security checklist mandatory: yes — untrusted skill text goes into LLM prompts.
- [ ] Skill text is passed as data inside delimiters; the judge prompt tells the model it is untrusted
- [ ] LLM keys never logged; errors from providers are mapped, not echoed

## Notes for Claude Code
- Spike M7 resolved 2026-12-17: one reference model (Claude Haiku 5.5) + BYOK model choice; cap $20/month, over the cap jobs wait for the next month.
