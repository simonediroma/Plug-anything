# M29 — Evaluate skills hosted elsewhere

## Context
From CR-11 (`docs/change-requests.md`), written back to `project-spec.md` v4.2.
Depends on M27, M16, M19 (reference set and fallbacks). Read first: `worker/src/tests/{consumer,run,budget,context}.ts`, `pipeline/checks.ts`.

## Objective
Marketers see which publicly available marketing skills measurably help, on which model, with a link to the exact version tested.

## Out of scope (do not do)
- Importing, serving or storing the text of an external skill.
- Scheduled runs, or runs on contributor keys.
- Behaviour tests.

## Acceptance criteria
- [ ] `npm run discover` queries the finders in `pipeline/external/config.json` and writes `config/external-skills.json`: GitHub folders at a full commit only, with the digest of every file, the detected license and the finder; it prints why the rest was skipped.
- [ ] `POST /admin/external-test` (`INGEST_TOKEN`) enqueues one run per reference model, once per version and model unless `force`.
- [ ] A run fetches only from `raw.githubusercontent.com`, stops before any LLM call if a digest differs, never mixes two providers in one score, and counts against the monthly cap.
- [ ] `/evaluations` and its twin show every finished score, losses included, with the test's limits and a way to report an error; unmeasured skills are labelled so.
- [ ] `/evaluations/ai-catalog.json` lists measured skills with our third-party attestation and is valid ARD.
- [ ] Off (404) on a company instance.
  - Test: `npm test` · Build: `npm run typecheck`

## Data contract
| Entity.field | Type | Constraints |
|---|---|---|
| `external_runs` (`0010_external_runs.sql`) | table | no foreign key to `skills`; `finished_at` + `cost_usd` count in the cap |
| `config/external-skills.json` | `ExternalSkill[]` | checked by `isExternalSkill`; invalid entries are ignored by the Worker |

## Files created or modified
- `pipeline/external/{config.json,discover.ts,cli.ts}`, `config/external-skills.json`, `migrations/0010_external_runs.sql`
- `worker/src/external/{list,store,consumer,page,routes}.ts`, `worker/src/index.ts`, `worker/src/tests/budget.ts`
- `worker/test/external.test.ts`, `pipeline/test/discover.test.ts`

## Implementation — TDD
Write the failing test → implement → refactor.

## Pre-PR Gate
Apply `CLAUDE.md` §8 (5-axis review). Security checklist mandatory: yes.
- [ ] Names and descriptions are untrusted: escaped on the page and the twin (test).
- [ ] No entry can make the Worker fetch another host or leave its folder (test).

## Notes for Claude Code
- The score a finder returns is relevance: review the list by hand and use `exclude` for what is not marketing.
