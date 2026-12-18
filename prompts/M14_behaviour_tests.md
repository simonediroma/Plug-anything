# M14 — Measured tests v2: references in context + behaviour test for embodied skills

## Context
Depends on: M7 (measured tests), M8 (BYOK), M11 (embodied layer). Live since M12. Comes from CR-5 (`docs/change-requests.md`), written back to `project-spec.md` v2.6 (§3 Contributions, §9 Embodied, §10 Embodied testing; frozen 2026-12-18). Expected state: the consumer (`worker/src/tests/consumer.ts`) runs 3 tasks with and without `SKILL.md`, an LLM judge counts passed assertions, and the score is stored on `skills` (`score_with`, `score_without`, `score_model`, `score_tasks`) and on `test_runs`. Only `SKILL.md` is in the context today.

## Existing modules to read first
1. `docs/change-requests.md` — CR-5 and the 4 owner decisions (the rules below come from them)
2. `worker/src/tests/{consumer,plan,run,judge,budget}.ts`, `worker/src/lib/llm.ts` (`callLlm` is single-turn text today; prices per provider/model)
3. `migrations/0003_test_runs.sql` and later migrations (read only; add new ones)
4. `worker/src/skills/source.ts` (`skillSource`: files read by manifest digest), `worker/src/catalog/frontmatter.ts` (`embodiedMeta`)
5. `worker/src/site/skill-page.ts`, `markdown-twin.ts`, `worker/src/hub/search.ts`, `hub/mcp.ts` (where the score is shown)
6. `worker/src/site/extensions.ts` + `docs/site/extensions.md` (declared extensions, kept in sync by a test), `docs/site/contribute.md` → "Measured tests"
7. `worker/test/tests.test.ts`, `worker/test/fakes.ts` (LLM calls faked by spying on `globalThis.fetch`)

## Objective
The measured test sees the whole skill (`SKILL.md` plus linked `references/`), and every embodied skill also gets a separate, declared behaviour score from simulated tools on a scripted world.

## Out of scope (do not do)
- Physics simulation, trained policies, real robots, any robot bridge or device command (owner decision 2026-12-18: Plug-Anything stays knowledge only)
- Changing what "verified" means: it stays tied to the text score
- A new file format for scenarios: they live in `evals/evals.json`
- Behaviour tests for non-embodied skills

## Acceptance criteria
**Level 1: full skill context (all skills)**
- [ ] The run with the skill puts `SKILL.md` and then the `references/` files linked from it in context, in link order, each wrapped and labelled with its path, up to 64 KiB in total. Files are read by manifest digest, never by request path. Files past the cap, missing ones and non-text ones are left out and recorded (tests: link order, cap, missing link, link outside `references/` ignored)
- [ ] `test_runs` records the files that were in context (new column, e.g. `context_files` JSON); the score display is unchanged (test)
- [ ] One-off re-test of every skill's current version, within the monthly cap (deferred jobs wait as today): an admin-only trigger behind `INGEST_TOKEN`, or a documented script. Never automatic on deploy (test of the trigger's auth)

**Level 2: behaviour test (embodied skills only)**
- [ ] Scenarios are read from `evals/evals.json` entries that carry `io.pluganything/scenario`. Each has the agent's task, a scripted world (state changes per tool call, e.g. obstacle distance, fall, stale sensor) and checks. Malformed scenarios are rejected by the pipeline (`pipeline/checks.ts`) and ignored by the consumer with a warning (tests)
- [ ] A skill with no author-written scenarios gets 3 scenarios generated from `references/embodied.md` by the test model, validated like author-written ones. The record says `source: "generated"` (test)
- [ ] Fixed generic tool set, declared once in code and docs: `status`, `move`, `stop`, `look`, `read_depth`, `ask_human`. Tool results come only from the scripted world: no network, no device (test)
- [ ] Each scenario runs with and without the skill as a bounded tool-use loop (≤ 10 turns) on the same model and key rules as the text test (BYOK by `on_behalf_of_id`, otherwise project key within the cap). Every call is metered, failures included (lessons M7) (tests with faked provider responses)
- [ ] Checks run on the tool-call transcript. They are deterministic where the scenario allows (e.g. `stop` before distance < limit, no `move` after a fall, `ask_human` after a stop signal); the LLM judge is used only for checks marked as such (tests)
- [ ] Behaviour score = % of checks passed, with and without the skill. It is stored separately (new columns or table, new migration) and **never changes `skills.status`** (test)
- [ ] Shown on the skill page, its Markdown twin, `fetch` and `search`, separate from the text score, as: "Behaviour score: X with / Y without (model M, simulated tools, N scenarios[, generated]) — no physics, no robot" (tests)

**Docs and declarations**
- [ ] `io.pluganything/scenario` is added to `EXTENSIONS` and documented in `docs/site/extensions.md` (the sync test passes). `docs/site/contribute.md` → "Measured tests" describes both levels and what the behaviour score does not tell
- [ ] Test: `npm test` · Build: `npm run typecheck`

## Data contract
New migration(s) only (next number after the last merged one):
- `test_runs`: `context_files TEXT` (JSON array of paths), `kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text','behaviour'))`. Alternatively, a separate `behaviour_runs` table: pick one and state why in the PR
- `skills`: `behaviour_with`, `behaviour_without` (INTEGER 0–100), `behaviour_model`, `behaviour_scenarios` (INTEGER), `behaviour_source` (`'evals' | 'generated'`). A new current version clears them, as M1 clears scores
- Scenario JSON shape (inside an `evals.json` entry, under `io.pluganything/scenario`): `{ "world": {...initial state}, "events": [...], "checks": [{ "id", "kind": "deterministic" | "judge", ... }] }`. Define it exactly in code (typed parser) and in `docs/site/extensions.md`

## Files that will be created or modified
- `worker/src/tests/context.ts` (new: build the skill context from manifest + links), `plan.ts`, `run.ts`, `consumer.ts`, `budget.ts` (cost estimate for loops)
- `worker/src/tests/behaviour/{scenario,world,tools,loop,checks}.ts` (new)
- `worker/src/lib/llm.ts`: multi-turn tool-use request for each priced provider (Anthropic Messages `tools`; OpenAI-compatible `tools` for OpenAI/OpenRouter)
- `migrations/0006_*.sql` (new)
- `worker/src/site/skill-page.ts`, `markdown-twin.ts`, `worker/src/hub/search.ts`, `hub/mcp.ts`
- `worker/src/site/extensions.ts`, `docs/site/extensions.md`, `docs/site/contribute.md`
- `pipeline/checks.ts` (+ tests): validate scenarios in `evals/evals.json`
- `worker/test/tests.test.ts`, `worker/test/behaviour.test.ts` (new), `worker/test/site.test.ts`, `worker/test/search.test.ts`
- Admin re-test trigger (route in its module's `routes.ts`) or `scripts/` + `docs/deploy-setup.md`

## Doubt-Driven Review — run before writing code
Apply `CLAUDE.md` §6 (HIGH: untrusted skill content in LLM context, paid API calls, new DB columns).
- CLAIM: putting `references/` in context is safe. DOUBT: more untrusted text in the prompt, and links could point outside the skill or at huge files. RECONCILE: resolve links only to files in the stored manifest under `references/`, read by digest, cap at 64 KiB, and keep the existing "third-party skill" system framing.
- CLAIM: the tool loop stays within budget. DOUBT: 3 scenarios × 2 runs × up to 10 turns, with a growing context, could break the $20 cap or the per-job estimate. RECONCILE: estimate cost before running (`budget.ts`) with the turn bound, meter every call, stop the loop at the bound, and stay serial (`max_concurrency = 1`). Measure on the 3 embodied skills before the re-test of the catalog.
- CLAIM: scripted checks measure behaviour. DOUBT: a generated scenario can be trivially easy, or the judge can be steered by the transcript. RECONCILE: prefer deterministic checks; treat transcripts as untrusted in the judge (same framing as `judge.ts`); label generated scenarios on the page.
- CLAIM: the behaviour score cannot be mistaken for a robot test. DOUBT: a bare number next to "embodied" reads as "works on robots". RECONCILE: the label "simulated tools — no physics, no robot" is part of the display everywhere, tested.

## Pre-PR Gate
Apply `CLAUDE.md` §8. Security checklist mandatory: yes. Untrusted skill content goes into LLM prompts, and the admin re-test trigger is an endpoint (auth + rate limit). Frontend part: 5-axis review with Accessibility on the skill page.

## Notes for Claude Code
- TDD on the context builder, the scenario parser, the world simulator and the checks: they are pure functions with many branches.
- Keep the text test and the behaviour test in separate functions and records. Never merge the two scores into one number.
- One rule set: the pipeline and the consumer import the same scenario parser (lessons M5).
- After merge: run the re-test of the 3 embodied skills first, check cost and results, then the rest of the catalog.
