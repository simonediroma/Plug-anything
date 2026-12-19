# M16 — Measured tests v3: per-model scores, task origin, skill-use check, token cost

## Context
From CR-7 Part C (`docs/change-requests.md`), written back to `project-spec.md` v3.1 (§3 "scores per model", "test costs", curated import; §9 "Scores per model", "Curated import"; §10 "Per-model coverage", "Test cost with three models", "Independent tasks", "Verification of imported skills"; frozen 2026-12-19). Depends on M7/M14 (runner, behaviour tests, `/admin/retest`, Re-test workflow) and M8 (BYOK). M17 (benchmark suites, CR-6) and M18 (search by model) build on the per-model storage defined here.

## Existing modules to read first
1. `docs/change-requests.md` → CR-7 (Part C, owner decisions) and CR-6 (where suites take over, for the data contract only)
2. `worker/src/tests/{consumer,plan,run,judge,budget,context,routes}.ts`, `worker/src/tests/behaviour/*`, `worker/src/lib/llm.ts` (prices, `callLlm`, `callLlmTools`)
3. `migrations/0003_test_runs.sql`, `0006_behaviour_tests.sql`; `worker/src/catalog/store.ts` (score reset on a new version), `catalog/scores.ts`
4. Score display: `worker/src/site/skill-page.ts`, `markdown-twin.ts`, `worker/src/hub/search.ts`, `hub/mcp.ts`
5. Ingest and import: `worker/src/catalog/admin.ts` (`enqueueTestIfNew`), `.github/workflows/ingest.yml`, `pipeline/skill-author.sh`, `pipeline/import/`
6. `docs/lessons.md` → M7, M14 entries (metering, serial consumer, estimates only for project-key runs, judge retry, unstable generated tests)

## Objective
Every skill version is measured on each model of a declared reference set, and every score is stored and shown per model with its tasks, how the tasks were made, whether the run with the skill followed it, and the token cost with and without it.

## Out of scope (do not do)
- Benchmark suites, N repeated runs, intervals, pass^k (M17)
- `search`/`fetch` arguments for the caller's model (M18)
- Choosing which imported skills are verified, or in which order (owner decision pending, §10). This macro only stops the automatic test on import.
- Any average across models, or a score for a model the skill was not run on
- Rewriting a skill per model ("adapted variants", out of scope in CR-7)

## Acceptance criteria
**Reference set**
- [ ] The reference set is configuration, not code: a `[vars]` value (e.g. `REFERENCE_MODELS`) listing `provider:model` entries, v1 = `anthropic:claude-haiku-5-5`, `openai:gpt-5-mini`, plus the open-weight model once the owner chooses it. Every entry needs a price in `lib/llm.ts`: a model without one is rejected at startup of a run, never run unmetered (test).
- [ ] Project-key runs use one key per provider (`ANTHROPIC_API_KEY`, a new `OPENAI_API_KEY` and/or `OPENROUTER_API_KEY` secret). A provider without its key is skipped with a recorded reason, and the others still run (test).
- [ ] BYOK unchanged: a contributor's run is recorded under the model it actually used (§9) (test).

**Per-model runs and storage**
- [ ] One text run (and, for embodied skills, one behaviour run) per model of the set, each its own `test_runs` row with `model`, still serial (`max_concurrency = 1`), and each checked against the cap before it starts. Over the cap, the remaining models wait (deferred) and the finished ones keep their scores (test).
- [ ] New table (new migration), e.g. `skill_scores` (skill_id, version_digest, model, kind `text|behaviour`, score_with, score_without, task_count, task_origin, skill_use, tokens_with, tokens_without, run_id, measured_at), one row per (version, model, kind), cleared when a new version becomes current (test).
- [ ] `skills.status` becomes "verified" when the version has at least one measured text score on any model ("verified" keeps its meaning) (test).
- [ ] Legacy `skills.score_*` and `behaviour_*` columns get a defined meaning, written in the migration comment and `docs/lessons.md`: either a mirror of the score on the first model of the set, kept for existing clients, or retired with every reader moved to `skill_scores`. Pick one in the PR and test it.

**Task origin**
- [ ] Every run records `task_origin`:
  - `author` (from `evals/evals.json`);
  - `generated-from-skill` (today's generator);
  - `generated-independent`;
  - later `suite:<name>@<version>` (M17).
  The display names it next to each score (test).
- [ ] Independent tasks, for skills without author-written evals: tasks are generated from material that is not the skill body, and a verifier pass rejects tasks that the skill text answers verbatim or that cannot be checked. Every rejection is metered. The exact source material must follow the OpenSkillEval method, as far as it fits the Worker (see the DDR below). Tests with faked LLM replies.

**Skill-use check**
- [ ] For each run with the skill, record a `skill_use` value in [0, 1]: the share of the skill's steps found in the answer (text) or in the tool calls (behaviour), decided by the judge as untrusted data (judge framing, one retry on an invalid reply). It is shown next to the score and never changes the score (§9) (test).

**Token cost**
- [ ] `callLlm`/`callLlmTools` return input and output tokens next to `costUsd`. Each score stores the tokens spent with and without the skill, and the display shows them (test).

**Import without automatic tests**
- [ ] Skills ingested from `skills/imported/` are published "unverified" and are not enqueued on ingest. Contributor PR skills still are. The Re-test workflow and `POST /admin/retest` remain the way to run the imported batch (test on the ingest path).

**Display**
- [ ] Skill page, Markdown twin, `search` text and `fetch` metadata show one row per model and kind:
  - model, with / without, tasks and their origin, skill use, tokens with / without;
  - for behaviour, the existing "simulated tools — no physics, no robot" note;
  - no cross-model average anywhere.
  One helper feeds every surface (lesson M14) (tests).
- [ ] `docs/site/contribute.md` → "Measured tests" describes the reference set, task origins, skill use and tokens.
- [ ] Test: `npm test` · Build: `npm run typecheck`

## Data contract
New migration only (next number). `skill_scores` as above. `test_runs` gains `task_origin`, `skill_use`, `tokens_in`, `tokens_out` (or equivalent). `kind` and `model` already exist. A new current version clears `skill_scores` for the skill, as M1 clears scores.

## Files that will be created or modified
- `worker/src/tests/{consumer,plan,run,judge,budget}.ts`, new `worker/src/tests/{models,independent,skill-use}.ts`, `worker/src/tests/behaviour/loop.ts` (skill use from the trace)
- `worker/src/lib/llm.ts` (tokens in results, prices for the set)
- `migrations/0007_*.sql`; `worker/src/catalog/store.ts`, `catalog/scores.ts`
- `worker/src/catalog/admin.ts` / `.github/workflows/ingest.yml` (no enqueue for `skills/imported/`)
- `worker/src/site/skill-page.ts`, `markdown-twin.ts`, `worker/src/hub/search.ts`, `hub/mcp.ts`
- `wrangler.toml` (`REFERENCE_MODELS`, secrets list), `docs/deploy-setup.md` (new provider keys), `docs/site/contribute.md`
- Tests: `worker/test/tests.test.ts`, `behaviour-consumer.test.ts`, `site.test.ts`, `search.test.ts`, new `worker/test/models.test.ts`

## Doubt-Driven Review — run before writing code
Apply `CLAUDE.md` §6 (HIGH: paid calls on more providers, new secrets, schema change, untrusted content in prompts).
- CLAIM: three models fit the cap. DOUBT: cost × 3 (§10), and a provider outage or rate limit could leave half-measured versions. RECONCILE: check the cap per model run, keep finished models, defer the rest, and run the 3 embodied skills on all models first to measure the real cost before the catalog.
- CLAIM: "independent tasks" is well defined. DOUBT: the spec says "material that is not the skill" without naming the material. Fetching cited URLs from the Worker brings SSRF, licensing and cost questions, while using only the description may still leak the skill. RECONCILE: before coding, propose to the owner the material (for example the skill's `description` plus the category, never the body; or the `PROVENANCE.json` sources fetched in CI rather than in the Worker) and stop until the owner chooses. Do not guess.
- CLAIM: the open-weight model can be added later. DOUBT: it is not chosen (§10), and its provider (e.g. OpenRouter) and price must exist before a run. RECONCILE: ship with the two chosen models and a config that accepts the third with its price; the owner chooses before the production re-test.
- CLAIM: legacy score columns can stay. DOUBT: a mirror can be read as "the" score, which conflicts with the no-average rule. RECONCILE: if kept, label it with its model everywhere it appears, or retire it; decide in the PR.

## Pre-PR Gate
Apply `CLAUDE.md` §8. Security checklist mandatory: yes. New secrets (provider keys), more untrusted content in LLM prompts, and the admin re-test endpoint. Frontend: 5-axis review with Accessibility on the per-model table.

## Notes for Claude Code
- TDD on model selection, cap handling per model, task-origin labelling and the score table helper.
- Every LLM call is metered, failures included; estimates only for project-key runs (lessons M7, M14).
- After merge: Re-test workflow on the 3 embodied skills, check spend per model, then the rest of the catalog.
