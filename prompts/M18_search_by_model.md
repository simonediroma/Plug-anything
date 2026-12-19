# M18 — Search by the caller's model, and export format in `fetch`

## Context
From CR-7 (`docs/change-requests.md`), written back to `project-spec.md` v3.1 (§3 objective point 1, Success Metrics and the stop criterion; §9 "Model and format in `search`/`fetch`"; §10 "Per-model coverage" and "Success metrics"; frozen 2026-12-19). Depends on **M16** (per-model scores in `skill_scores`) and **M15** (`exportSkill`). Owner decisions, 2026-12-19:
- with a model, every skill is returned, those with a measured gain on that model first;
- nothing is hidden;
- without a model the ranking is unchanged;
- model and format are optional arguments declared under `io.pluganything/*`.

## Existing modules to read first
1. `docs/change-requests.md` → CR-7 (owner decisions), `project-spec.md` §3, §9, §10
2. `worker/src/hub/{search,mcp}.ts` (tool schemas, ranking, token budget, JSON-RPC errors, lesson M3), `worker/src/hub/registry/*` (only if scores are exposed there)
3. M16's `catalog/scores.ts` / `skill_scores`; M15's `worker/src/exports/`
4. `worker/src/site/extensions.ts` + `docs/site/extensions.md`, `docs/site/connect.md`
5. `worker/src/admin/log.ts` (activity log, for the stop-criterion counts)

## Objective
An agent that tells `search` its model gets skills ranked by measured gain on that model, each with its score there. `fetch` can return a skill directly in a host export format.

## Out of scope (do not do)
- Hiding skills without a gain (owner decision: nothing hidden)
- New tools beyond `search` and `fetch`, or changing their OpenAI MCP shape beyond the declared optional arguments
- **Counting "distinct outside agents" for the stop criterion.** The counting rule is an open owner decision (§10 "Success metrics"). Log what is needed (below), but implement no count or dashboard number until the owner defines the rule.

## Acceptance criteria
- [ ] `search` accepts an optional model argument under a declared name (e.g. `io.pluganything/model`), and `fetch` an optional format argument (e.g. `io.pluganything/format`: `cursor`, `copilot`, `agents-md`, `system-prompt`). Both go in `EXTENSIONS`, `docs/site/extensions.md` (the sync test passes) and the tool `inputSchema`. Invalid values are JSON-RPC `-32602` (lesson M3) (tests).
- [ ] Model matching: the caller's value is normalised to the stored model ids (e.g. a provider prefix or a date suffix). An unknown model is accepted and simply has no scores (§10 "Per-model coverage") (test).
- [ ] Ranking with a model:
  1. skills with a measured gain on that model (text score with > without), by gain;
  2. then the rest, in today's order (verified first, then similarity).
  Every result carries its score on that model when one exists, labelled with model and task origin. Without the argument, results are byte-identical to today's (tests).
- [ ] The token budget still holds. Score lines count against it, and whole results are dropped from the tail with a warning, as today (test).
- [ ] `fetch` with a format returns the M15 export text (and its warnings) instead of `SKILL.md`, with the same untrusted-content framing. Without the format it is unchanged (test).
- [ ] Activity log: record the declared model (normalised) on `search` calls, and which result was then loaded (`fetch` / `resources/read`) or exported. Never record skill content or full queries beyond what the log already keeps. These are the inputs for the stop criterion's future count (test on the log shape).
- [ ] `docs/site/connect.md` documents both arguments with examples, and says that a client which ignores them gets today's behaviour.
- [ ] Test: `npm test` · Build: `npm run typecheck`

## Data contract
No new score storage (M16). At most a migration or Analytics Engine field change for the activity log, documented.

## Files that will be created or modified
- `worker/src/hub/search.ts`, `hub/mcp.ts`; `worker/src/catalog/scores.ts` (lookup by model)
- `worker/src/site/extensions.ts`, `docs/site/extensions.md`, `docs/site/connect.md`
- `worker/src/admin/log.ts` (fields only)
- Tests: `worker/test/search.test.ts`, `proxy.test.ts` (if `fetch` changes there), `admin-log.test.ts`

## Doubt-Driven Review — run before writing code
Apply `CLAUDE.md` §6 (public API change, untrusted inputs, ranking).
- CLAIM: ranking by gain is fair. DOUBT: a gain measured on generated tasks or a single run can be noise (lessons M14), and a suite score (M17) and a generated-task score are not comparable. RECONCILE: rank first by suite scores where they exist (with interval), then other measured gains, and always show the task origin. Never rank by similarity alone (lesson: search poisoning).
- CLAIM: the model argument is harmless. DOUBT: it is caller-controlled text that reaches logs and queries. RECONCILE: validate against a strict pattern and a length cap, normalise before use, and use parameterised SQL only.
- CLAIM: `fetch` with a format keeps the contract. DOUBT: clients expecting `SKILL.md` might break. RECONCILE: format only when asked; the response says which format it carries.

## Pre-PR Gate
Apply `CLAUDE.md` §8. Security checklist mandatory: yes: a public MCP API change with new untrusted arguments (validation, rate limits unchanged, log fields).

## Notes for Claude Code
- TDD on model normalisation and the two-tier ranking.
- The stop criterion's 60 days start when this macro goes live. Tell the owner the counting rule is still open before merging.
