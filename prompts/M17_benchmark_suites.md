# M17 — Benchmark suites: fixed versioned items, repeated runs, intervals, pass^5

## Context
From CR-6 (`docs/change-requests.md`), written back to `project-spec.md` v3.1 (§3 "benchmark suites", §8 differentiator (1), §9 "Benchmark suites", §10 "Independent tasks" and "Benchmark suites"; frozen 2026-12-19). Depends on **M16** (per-model runs, `skill_scores`, task origin). Owner decisions, 2026-12-19:
- items public now;
- suites change by PR with the owner's recorded approval;
- 5 runs × 10 items;
- "verified" unchanged;
- first suites: biped-safety, cooking, skill-authoring, robot-coding.

## Existing modules to read first
1. `docs/change-requests.md` → CR-6 (problem, changed requirement, decisions) and CR-7 (task origin, reference set)
2. M16's `worker/src/tests/*` (per-model runs, `skill_scores`, display helper), `worker/src/tests/behaviour/scenario.ts` (scenario format), `worker/src/tests/plan.ts` (text task format)
3. `pipeline/checks.ts` (shared parsers, lesson M5), `worker/src/catalog/frontmatter.ts` (`metadata`), `worker/src/site/extensions.ts` + `docs/site/extensions.md`
4. `docs/lessons.md` → "Generated tests are not stable", M14 entries

## Objective
A skill that names a benchmark suite is measured on that suite's fixed items, 5 times with and 5 times without the skill on each reference model, and its score is a mean with a 95 % interval (plus pass^5 for behaviour), comparable with every other skill on the same suite version and model.

## Out of scope (do not do)
- A held-out split (later, by its own CR)
- Changing "verified"
- Suites beyond the first four
- Leaderboard ranking by anything other than measured scores

## Acceptance criteria
- [ ] Suites live in `benchmarks/<name>/<version>/suite.json`. They hold text items (`prompt` + `assertions`, the existing format) and, for embodied categories, behaviour items (`io.pluganything/scenario`, the existing format): 10 items, 8 text + 2 behaviour where embodied. A typed parser is shared by pipeline and Worker (test).
- [ ] Each suite version has an approval record (e.g. `approvedBy` in the suite file, set only by the owner). The pipeline fails a suite change without it, and fails any edit to an existing version: a change must be a new version (tests).
- [ ] Skills name their suite in frontmatter `metadata` with `io.pluganything/benchmark: "<name>"`, a declared extension. Add it to `EXTENSIONS` and to `docs/site/extensions.md` (the sync test passes). The pipeline fails an unknown suite. The latest suite version is used unless the skill pins one (test).
- [ ] Suites reach the Worker at ingest or deploy (bundled, or ingested like skills), read by version, never regenerated (test).
- [ ] A suite skill runs every item 5 times with and 5 times without the skill per model. The score is the mean pass rate with a 95 % interval, and behaviour items also report pass^5 (the share of scenarios passed in all 5 runs). `task_origin = suite:<name>@<version>`. Tests with faked replies check the interval and pass^5 maths.
- [ ] Baseline reuse: the "without" runs are keyed by suite version + model and measured once. Later skills on the same suite and model reuse them (test). The baseline also records its own cost and date.
- [ ] The cost estimate covers 10 items × 5 runs × 2 sides per model (behaviour items with loops), plus the judge retry. It is checked per model run against the cap, and deferral works as in M16 (test).
- [ ] Display: every suite score shows suite name and version, model, runs, item count, mean with interval, and pass^5 for behaviour. A per-suite page `/benchmarks/<name>` lists skills on each suite version and model, ranked by measured score only, with a Markdown twin (tests).
- [ ] The first four suites are written: biped-safety (walk-around-obstacles, kung-fu), cooking (fry-an-egg), skill-authoring (create-a-skill), robot-coding (train-a-microduck-move, connect-microduck-to-an-agent). Each enters only with the owner's recorded approval, and the skills declare their suite.
- [ ] `docs/site/contribute.md` explains suites, runs, intervals and pass^5, and how to propose items.
- [ ] Test: `npm test` · Build: `npm run typecheck`

## Data contract
New migration only:
- suite versions and items, or a digest of the bundled file;
- per-item, per-run results;
- a baseline cache keyed by (suite, version, model);
- `skill_scores` gains `runs`, `ci_low`, `ci_high`, `pass_all` (or equivalent).

## Files that will be created or modified
- `benchmarks/{biped-safety,cooking,skill-authoring,robot-coding}/1.0/suite.json` (new)
- `worker/src/tests/suites/{parse,run,stats,baseline}.ts` (new); `worker/src/tests/consumer.ts`, `budget.ts`
- `pipeline/checks.ts` (+ tests): suite reference, suite files, approval, immutability
- `worker/src/site/extensions.ts`, `docs/site/extensions.md`, `docs/site/contribute.md`, a new benchmarks route in its own `routes.ts`
- `migrations/0008_*.sql`; tests: `worker/test/suites.test.ts`, `pipeline/test/checks.test.ts`, `site.test.ts`

## Doubt-Driven Review — run before writing code
Apply `CLAUDE.md` §6 (HIGH: cost, schema, a public ranking).
- CLAIM: 5 × 10 runs on each model of the reference set fit the cap (CR-8, spec v4.0: the public set is two open-weight models via NVIDIA, possibly on a free tier; the $0.30–0.75 estimate below assumed three models, two commercial). DOUBT: about $0.30–0.75 per skill, 25–60 skills a month (§10), and baseline reuse saves less while each suite has one or two skills. RECONCILE: measure the first suite on one model first, record the real cost, and make N and the item count configuration so the owner can shrink them (§10 allows it).
- CLAIM: a 95 % interval is meaningful. DOUBT: 10 items × 5 runs are not independent (runs of the same item correlate). RECONCILE: compute the interval over items (each item's mean over its runs), state that in the docs, and test the maths on known inputs.
- CLAIM: public items are acceptable. DOUBT: authors can tune to them (§10). RECONCILE: versioning and the approval record make every change visible; keep the held-out CR on the list.
- CLAIM: ranking is fair. DOUBT: skills measured on different suite versions or models are not comparable. RECONCILE: rank only within the same suite version and model, and show both.

## Pre-PR Gate
Apply `CLAUDE.md` §8. Security checklist mandatory: yes (paid calls, untrusted skill content, a new public page). Frontend: 5-axis review with Accessibility on the ranking page.

## Notes for Claude Code
- TDD on the stats (mean, interval, pass^5), the baseline cache key and suite immutability.
- One rule set: pipeline and consumer import the same suite parser (lesson M5).
