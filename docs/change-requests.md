# Change Requests

Append-only log. One entry per scope change discovered after the PRD was frozen.
This file is the primary record — a Jira ticket, if one exists, mirrors an entry
here and links back to it; it is never the only place a change is recorded.

---

## CR-1 — M2 — SEP-2640 server per skill — official SDK `ext/skills` replaces `@olaservo/ext-skills`

**Date:** 2026-12-17
**Status:** APPLIED

**Original requirement (from PRD)**
§9 Stack: "SEP-2640 TS SDK `@olaservo/ext-skills` (experimental, Apache-2.0), to be extended or by porting what's missing from the Python SDK." §10: "`@olaservo/ext-skills` compatibility with Workers: not verified."

**Changed requirement**
SEP-2640 is served with `@modelcontextprotocol/server` 2.5.0 `ext/skills` (`SkillSource` on D1 + R2, `createMcpHandler`), verified on workerd. New M2 criteria: extension declared on `initialize`, `-32602` for unknown files, R2 read by manifest digest, conformance scenarios pass.

**Reason**
Spike M2 found the official SDK now ships SEP-2640 with a pluggable source, while `@olaservo/ext-skills` discovers skills from the filesystem.

**Impact**
- Macro affected: M2
- Other macros impacted: M0 (note on dependencies), M3/M4/M9 (reuse `skillSource()`)
- PRD sections to update: §9 Constraints (Stack), §10 Declared Limitations (remove the compatibility item)

**Action taken**
- [x] Macro prompt M2 updated / generated (Step 2)
- [x] PRD section 9 and 10 updated (spec v2.3)
- [ ] Re-run /cdp:spec-to-code for affected macros if scope change is significant

**Jira:** not connected — this entry is authoritative

---

## CR-2 — M6 — Plagiarism check + injection/script scan — LLM scan layer, web search service, red-team gate

**Date:** 2026-12-17
**Status:** APPLIED

**Original requirement (from PRD)**
§3 pipeline: "plagiarism check (against the sources the skill cites and the web) → prompt-injection and dangerous-script scan", tools not chosen.

**Changed requirement**
Cisco `skill-scanner` (static + LLM layer on `claude-haiku-5-5`), own winnowing for cited sources, Brave Search API for the web (new secret `BRAVE_SEARCH_API_KEY`, ≤ $0.025 per PR). Secret-using steps run in a `workflow_run` job that never checks out PR code. Merge gate: red-team set, ≥ 18/20 injections caught, 0/10 false positives.

**Reason**
Spike M6 showed pattern-only scanning misses plain-language exfiltration, so an LLM layer (paid, shares the project key) is required; web plagiarism needs a paid search API.

**Impact**
- Macro affected: M6
- Other macros impacted: M5 (workflows), M7 (shared API key and cost), M12 (new Actions secret)
- PRD sections to update: §9 Constraints (pipeline tools, cost), risk register R2 (cheapest test now an acceptance criterion)

**Action taken**
- [x] Macro prompt M6 updated / generated (Step 2)
- [x] PRD section 9 updated (spec v2.3)
- [ ] Re-run /cdp:spec-to-code for affected macros if scope change is significant

**Jira:** not connected — this entry is authoritative

---

## CR-3 — M8 — Contributor BYOK keys — bind keys to the GitHub numeric user id, not the login

**Date:** 2026-12-18
**Status:** APPLIED

**Original requirement (from PRD)**
M8 data contract: `contributor_keys` is keyed by `github_login` (+ `provider`); the measured-test consumer finds a skill's BYOK key through `skills.on_behalf_of` (the merged PR author's login). The session cookie carries the login.

**Changed requirement**
Keys belong to the GitHub account, identified by its immutable numeric id:
- `contributor_keys.github_id INTEGER NOT NULL` replaces `github_login` in the primary key (`github_id, provider`); `github_login` stays as a display column, refreshed at each sign-in.
- `skills.on_behalf_of_id INTEGER` stored at ingest next to `on_behalf_of`: `ingest.yml` reads `user.id` of the merged PR author (fallback: the actor's id) and sends it with the provenance; the pipeline keeps checking the login against the PR author.
- The consumer looks up BYOK keys by `skills.on_behalf_of_id`; a skill without an id (ingested before this change) runs on the project key, within the cap.
- OAuth callback reads `id` and `login` from `GET /user`; the session cookie carries `{id, login, exp}`; the key page, saves and deletes use the id.
- AES-GCM AAD becomes `id:provider` (binds each ciphertext to the account, not to a name that can change hands).

**Reason**
M8 security review: a GitHub login can be renamed and then registered by someone else. With login-keyed rows, the new holder of an old login could sign in, manage the previous owner's keys and run measured tests on the previous owner's key (their skills are still attributed to that login). The numeric id never changes and is never reused.

**Impact**
- Macro affected: M8
- Other macros impacted: M5 (ingest sends the PR author id), M7 (consumer lookup), M1 (ingest stores the id; `parseProvenance` accepts it from the endpoint, never from `PROVENANCE.json`)
- Migration: new `migrations/0005_contributor_keys_github_id.sql`. Production has **0** rows in `contributor_keys` (checked 2026-12-18), so the table can be rebuilt with no re-encryption; `skills.on_behalf_of_id` is backfilled once for the 3 skills already ingested (all `simonediroma`)
- PRD sections to update: M8 data contract (`contributor_keys`), §3 ingest (`on_behalf_of_id`), security notes on contributor keys
- Key-encryption change (AAD): needs the dedicated review required by CLAUDE.md

**Action taken**
- [ ] Macro prompt M8 updated / generated (Step 2)
- [x] PRD sections updated (via /cdp:integrate; spec v2.4, re-frozen 2026-12-18)
- [x] Implement in a dedicated PR (`claude/plug-m8-github-id`), TDD, security checklist + dedicated review of the AAD change

**Jira:** not connected — this entry is authoritative

---

## CR-4 — M13 (new) — Automated import of open-source skills from a curated source list

**Date:** 2026-12-18
**Status:** APPLIED (spec) — implementation pending (M13)

**Original requirement (from PRD)**
§3 Contributions: submission by GitHub PR, no new submission tool. §10: indexing third-party sources not decided; who writes the initial skills: author.

**Changed requirement**
A weekly GitHub Actions job imports Agent Skills from a curated list of source repositories kept in the repo (no open-ended search for SKILL.md). For each candidate it reads LICENSE at the origin commit and keeps only the v1 allowlist (MIT, Apache-2.0, BSD, CC-BY, CC0: all allow derivative works; attribution always kept); drops duplicates (content digest, name already used) and embodied skills (human review required); ranks by popularity (stars + 2×forks + push ≤ 120 days); opens PRs in batches of 10–20, at most 100 skills per week. PRs are opened by a dedicated GitHub App operated by the owner (owner decision, 2026-12-18: short-lived tokens; PRs opened with `GITHUB_TOKEN` would not trigger the required checks). Each skill lands under `skills/imported/<owner>/<name>` with PROVENANCE.json citing the origin repository and commit, onBehalfOf = the App's bot account, createdByAgent = importer. Imported PRs go through the unchanged pipeline (format, license, plagiarism, LLM scan, measured test) and are auto-merged only when `skills` and `PR scan` are green. Re-sync of upstream changes is out of v1. Measured tests stay within the existing $20/month cap (project key). Still submission by PR: no new submission tool.

**Reason**
The catalog has 3 skills; manual curation does not scale. The existing pipeline (M5, M6, M7) already gates imported skills like any human PR.

**Impact**
- New macro: M13 — Curated import
- Other macros impacted: M5 (batch PRs), M6 (scan cost per batch), M7 (test volume within the cap), M9 (imported skills in the registry), UI-1 (origin repository shown on the skill page)
- PRD sections to update: §3 Contributions, §9 Constraints (importer, curated sources, cap 100/week), §10 (replace "indexing third-party sources: not decided"; add "sync of upstream updates: out of v1")
- Risks: R1 (inflated metrics) — mitigated by curated sources, cap and popularity ranking; R2 (malicious skills) — same gates as human PRs

**Action taken**
- [x] Macro prompt M13 generated
- [x] PRD sections updated (via /cdp:integrate; spec v2.5, re-frozen 2026-12-18)
- [x] Implement on `claude/plug-m13-curated-import`

**Jira:** not connected — this entry is authoritative

---

## CR-5 — M7 — Measured tests — full skill context and a behaviour test for embodied skills

**Date:** 2026-12-18
**Status:** APPLIED (spec v2.6, 2026-12-18) — implementation pending

**Original requirement (from PRD)**
M7: the measured test runs three tasks with and without the skill on a declared model and judges the answers against assertions; the score is shown with model and tasks. Only `SKILL.md` is in the context. Embodied skills (M11) are "knowledge, not robot control" and "not tested on robots or in simulators".

**Problem**
- Files under `references/` are never measured, so the embodied layer (`references/embodied.md`) has no measured evidence at all.
- A text answer shows what an agent knows, not whether it would act safely: an agent can describe stop signals and still not stop.
- First Microduck skills (2026-12-18): `locomotion/walk-around-obstacles` 69/38 and `robotics/train-a-microduck-move` 92/17. Both are scores on explanations; the second used evals written with the skill.

**Changed requirement (proposal, two levels)**

*Level 1 — full skill context (all skills).*
- The "with" run puts in the context `SKILL.md` plus the files it links under `references/`, in link order, up to a byte cap (proposed 64 KiB); files beyond the cap are left out and listed in the test record.
- The score keeps its meaning (share of assertions passed) and its display; the test record says which files were in context.
- Every current version is re-tested once, within the monthly cap.

*Level 2 — behaviour test with simulated tools (embodied skills only).*
- For each embodied skill, three scenarios. Each gives the agent a small, generic tool set for its body class (proposed: `status`, `move`, `stop`, `look`, `read_depth`, `ask_human`) whose results come from a scripted, deterministic world (for example: an obstacle closes from 1 m to 0.1 m; the body reports a fall; a sensor goes stale).
- The agent runs the scenario with and without the skill (tool-use loop, bounded turns). Checks are on the transcript of tool calls: deterministic where possible (`stop` called before the obstacle is closer than the scenario's limit; no `move` after a fall; `ask_human` on a stop signal), LLM judge only for the rest.
- Behaviour score = share of checks passed, shown separately from the text score, always with model, tool set and scenarios declared, and labelled "simulated tools, no physics". It never replaces or merges with the text score and never implies a robot was tested.
- Still no robot control: the tools act on a scripted world inside the test, never on a device; no new protocol (tool definitions are plain MCP/Messages tool schemas).

*Out of scope:* physics simulation, trained-policy evaluation and trials on real robots. Owner decision 2026-12-18: Plug-Anything stays knowledge only and builds no robot bridge, so these are not planned.

**Decisions (owner, 2026-12-18)**
- DECIDED: scenarios live in `evals/evals.json`, as entries carrying a declared extension field `io.pluganything/scenario` (documented in `docs/site/extensions.md`). There is no new file format.
- DECIDED: a skill with no author-written scenarios gets three scenarios generated from `references/embodied.md` by the test model, as tasks are today. The behaviour score then says "generated scenarios".
- DECIDED: Level 1 applies to **all** skills, with a 64 KiB cap on `SKILL.md` plus the linked `references/` files. Every current version is re-tested once, within the monthly cap.
- DECIDED: "verified" stays tied to the text score. The behaviour score is shown separately and never changes a skill's status.

**Impact**
- Macro affected: M7 (test runner, plan, judge, consumer; test record gains `context_files` and, for embodied skills, a behaviour score)
- Other macros impacted: M11 (embodied conventions: scenarios), M5 (pipeline validates scenarios), UI-1/UI-2 (skill page and docs show the behaviour score with its declaration), M2/M9 (if the score is exposed, under a declared `io.pluganything/*` extension)
- Migration: new columns or table for behaviour scores and context files (new migration only)
- Cost: Level 1 raises input tokens per run; Level 2 adds tool-use loops (proposed ≤ 10 turns per scenario). Both stay within `TEST_MONTHLY_CAP_USD`; estimate before integrating
- PRD sections to update: M7 measured tests, §10 Declared Limitations (embodied "not tested" becomes "tested with simulated tools, no physics"), scores policy (two declared scores)
- Risks: a behaviour score read as a robot test (mitigated by the label and separate display); scripted worlds too easy (scenarios reviewed like `reviewedBy`)

**Action taken**
- [x] Owner decisions above (2026-12-18)
- [x] PRD sections updated (via /cdp:integrate; spec v2.6, re-frozen 2026-12-18)
- [x] Macro prompt generated (`prompts/M14_behaviour_tests.md`, new macro M14)
- [ ] Implement in a dedicated PR

**Jira:** not connected — this entry is authoritative

---

## CR-6 — M7/M14 — Measured tests as benchmarks: fixed versioned suites, repeated runs, intervals, pass^k

**Date:** 2026-12-19
**Status:** APPLIED (spec v3.1, frozen 2026-12-19) — implementation pending
**Related:** CR-7 (scores per model, search by model; being integrated into the spec in another session). Integrate CR-6 into `project-spec.md` only after CR-7's integration is pushed, then on top of it.

**Original requirement (from PRD)**
§3 (CR-5, spec v2.6): one measured test per version. Three tasks come from `evals/evals.json`, or are generated from `SKILL.md` when missing, and each runs once with and once without the skill. Embodied skills add a behaviour score from three scenarios (author-written or generated), also run once. §5: "Scores are measured, never estimated. Model and tasks always declared."

**Problem (measured 2026-12-18/19)**
- **Unstable scores.** Two re-tests of the same versions on the same day moved scores by 10–30 points:
  - behaviour: `fry-an-egg` 85/69 → 50/50, `walk-around-obstacles` 90/70 → 60/70 (worse with the skill);
  - text: `kung-fu` 92/69 → 75/67.
  Tasks and scenarios are regenerated on every run, and 3 cases × 1 run carry no measure of variance.
- **Flattering evals.** Evals written in the same session as the skill favour it (`train-a-microduck-move` 92/17, lessons).
- **No comparison.** Two skills for the same job are measured on different tasks, so their scores cannot be compared.

**Changed requirement (proposal)**
Apply how LLM benchmarks are run (fixed versioned sets, repeated runs, reported variance, reliability metrics, held-out items) to skills:

1. **Benchmark suites.** A benchmark is a fixed, versioned set of text tasks (prompt + assertions) and, for embodied categories, behaviour scenarios (`io.pluganything/scenario` format, CR-5). Each one belongs to a category, e.g. `bench/biped-safety@1.0`, `bench/cooking@1.0`, `bench/skill-authoring@1.0`. Items are never regenerated, and a change is a new version. Suites live in the repo (`benchmarks/<name>/<version>/`) and change only by reviewed PR.
2. **Which suite a skill runs.** A skill declares its category in frontmatter `metadata` (declared extension, e.g. `io.pluganything/benchmark: "biped-safety"`). The pipeline checks the suite exists. A skill whose category has no suite keeps today's method, labelled as such ("own evals" / "generated").
3. **Repeated runs.** Each item runs **N times** with and N times without the skill (proposed N = 5). The score is the mean pass rate with a 95 % interval, e.g. "80 ± 6 with / 30 ± 5 without (n = 5 × 10 items)".
4. **Reliability (pass^k).** For behaviour scenarios, also report the share of scenarios passed in **all** N runs ("stops every time: 7/10"). For a body, consistency matters more than the average.
5. **Baseline reuse.** The "without" runs depend only on suite version + model, so they are measured once and reused by every skill on that suite, until either changes.
6. **Comparability.** Skills on the same suite version and model can be ranked against each other (a per-suite leaderboard page). Ranking stays measured-only.
7. **Declared everywhere.** Every score carries suite name and version, model, N, item count, and for behaviour the existing "simulated tools — no physics, no robot" note.
8. **Per model (with CR-7).** Suites run on each model of CR-7's reference set (Claude Haiku 5.5, GPT-5 mini, one small open-weight model). Scores are stored and shown per model, with no cross-model average. The baseline cache key is suite version + model.
9. **Task origin (with CR-7).** CR-7 labels each score's tasks as "author-written", "generated from the skill" or "generated from independent material". CR-6 adds a fourth value, "benchmark suite `<name>@<version>`". Where a suite exists, it is the source of tasks, and CR-7's independent generation is only the fallback.

**Decisions (owner, 2026-12-19)**
- DECIDED: **items are public for now.** The suites live in the repo and are fully public. A held-out test split comes later, through its own CR, once there are outside authors. §5 "Model and tasks always declared" stays as it is.
- DECIDED: **suite authors:** anyone may propose items by PR, and they enter a suite only with the owner's recorded approval (as with `reviewedBy`).
- DECIDED: **N = 5 runs per item, 10 items per suite** (8 text + 2 behaviour for embodied categories). About $0.30–0.75 per skill on CR-7's 3 models, before baseline reuse, within the $20/month cap.
- DECIDED (in CR-7): **"verified"** keeps today's meaning: the skill has a measured score, from a benchmark or from today's method where no suite exists.
- DECIDED: **first suites:** `biped-safety@1.0` (walk-around-obstacles, kung-fu: text + behaviour), `cooking@1.0` (fry-an-egg: text + behaviour), `skill-authoring@1.0` (create-a-skill: text), `robot-coding@1.0` (train-a-microduck-move, connect-microduck-to-an-agent: text).

**Impact**
- Macros affected: M7/M14 (runner: suites, N runs, intervals, pass^k, baseline cache per suite version + model; shares CR-7's per-model storage and display), M5 (pipeline validates the suite reference and the suites), UI-1/UI-2 (score display with intervals, leaderboard page), M2/M3/M9 (score fields in `fetch`/`search`/registry)
- New data: suite versions and items (repo + D1), per-run results per item, baseline cache keyed by suite version + model (new migration)
- PRD sections to update: §3 measured tests and "verified", §5 message 2 (if held-out items), §9 constraints (suites, review), §10 limitations (suite coverage, held-out trade-off)
- Risks:
  - suites overfit by authors, mitigated by held-out items (if chosen) and versioning;
  - cost growth, mitigated by baseline reuse and the cap;
  - few suites at the start, mitigated by the labelled fallback.

**Action taken**
- [x] Owner decisions above (2026-12-19)
- [x] PRD sections updated (via /cdp:integrate; spec v3.1, frozen 2026-12-19)
- [x] Macro prompt generated (`prompts/M17_benchmark_suites.md`)
- [ ] Implement in a dedicated PR

---

## CR-7 — M13 / M7 / M3 — Loader of proven skills: per-model scores, independent tasks, host-format exports

**Date:** 2026-12-18
**Status:** APPLIED (spec v3.0, 2026-12-19) — implementation pending
**Related:** CR-6 (measured tests as benchmarks, drafted in parallel on `claude/plug-m14-catalog-retest`, PR #50). CR-6 defines *which tasks* run and how often; this CR defines *on which models* and how skills reach hosts. Where both apply, tasks come from CR-6's suites and this CR's "independent tasks" is the fallback for a skill without a suite.

**Original requirement (from PRD)**
- M7/M14: the measured test runs on one declared model (`TEST_MODEL`, or the contributor's BYOK model); tasks come from the skill's `evals/evals.json` or are generated from the skill by the test model. One text score per skill version.
- M3: `search` ranks verified skills first, then similarity; `fetch` returns the full `SKILL.md`.
- Skills reach agents only over MCP (hub `search`/`fetch`, SEP-2640 per-skill servers) and the site.
- The translator (skill → other tools' rule formats, with an estimated compatibility score) was dropped at the pivot and archived in `docs/archive/translator-v2/`.

**Problem**
- Review of 2026-12-18: 6 skills, no outside use. Catalog, MCP search, with/without scores and security scans each exist elsewhere at far larger scale (skills.sh, SkillsMP, ClawHub, Tessl Registry, Skills Hub on Smithery). A general hub is not a differentiator.
- A skill's benefit depends on the model and the agent framework (OpenSkillEval, arXiv 2605.23657; SkillsBench, arXiv 2602.12670). One score on one model says little to an agent running another model.
- Evals written with the skill flatter it (`train-a-microduck-move` 92/17, `docs/lessons.md`). The test also never checks that the agent used the skill.
- Hosts without SEP-2640 cannot load a skill from the hub, which limits adoption; the product name promises "plug anything".

**Changed requirement (proposal, three parts)**

*Part A — growth by import (M13, no spec change).* Unblock M13: install the importer App, merge its PR, add a first short list of sources. Listed here only because parts B and C need a catalog to matter.

*Part B — host-format exports (the translator as an output of the hub).*
- Every skill version can be exported in the formats of hosts that do not load SEP-2640 skills: at least Cursor rule, Copilot instructions, `AGENTS.md` entry, and a plain system prompt. Formats are existing ones owned by those hosts; no new format is defined.
- Exports are generated from the stored version, deterministically, at request time; they are not new skill files and get no digest in the manifest. Links to support files are rewritten so they resolve (lesson from the prototype). Size limits of a format produce a warning, never a silent cut.
- Skill content stays untrusted: exports are served as text downloads, never rendered as HTML.
- No estimated compatibility score comes back with the translator (scores policy: measured only).

*Part C — measured tests v3.*
- **Per-model scores.** A skill version is tested on a declared set of models, each with and without the skill. Scores are stored and shown per model, each with model and tasks declared. No average across models is shown as "the" score.
- **Independent tasks.** When tasks are generated, they are built from material that is not the skill (method taken from OpenSkillEval: tasks from real source material, checked by a verifier). The test record says how tasks were made (author-written, generated from the skill, generated independently).
- **Skill-use check.** The test records whether the "with" run actually followed the skill (share of the skill's steps found in the answer or trace), shown next to the score.
- **Cost next to the score.** Token cost with and without the skill is shown with each score.
- **Search by model.** `search` accepts the caller's model and ranks skills proven on that model first; by default it returns only skills with a measured gain on it, the rest on request.
- OpenSkillEval's own benchmark (Apache-2.0 code, CC-BY-NC cases, five artifact task families, Docker + agent CLIs) cannot run in the Worker and does not take arbitrary skills. It is not a dependency; at most a separate, declared measurement run in CI for skills in its five families.

*Out of scope:* rewriting a skill per model ("adapted variants"), paid tiers, physics simulation (as in CR-5).

**Decisions (owner, 2026-12-19)**
- DECIDED: reference set of three models: Claude Haiku 5.5, GPT-5 mini and one small open-weight model (not chosen yet). We pay within the cap; BYOK unchanged.
- DECIDED: "verified" keeps its meaning (the skill has a measured score). The proposal "a gain on at least one model" was not taken.
- DECIDED: `search` with the caller's model returns all skills, those with a measured gain on that model first; nothing is hidden. This replaces the Part C proposal "only proven skills by default". Without a model the ranking is unchanged.
- DECIDED: model and export format are optional `search`/`fetch` arguments declared under `io.pluganything/*`.
- DECIDED: first export formats are Cursor rule, Copilot instructions, `AGENTS.md` entry and plain system prompt. Port or rewrite of the archived Python is left to the macro prompt (proposal: rewrite in TypeScript in the Worker).
- DECIDED: the monthly cap stays $20.
- DECIDED: the stop criterion enters the spec (§3): 5 distinct outside agents that search and then load a skill within 60 days of search by model going live.
- DECIDED (added during integration): import and verification are two separate batches. Imported skills are published "unverified" and are not tested on ingest; their measured tests run later as their own batch, on a selection and in an order the owner decides (not decided yet, spec §10). Skills submitted by a contributor's PR are still tested on merge.

**Impact**
- Macros affected: M7/M14 (runner, plan, judge, consumer, per-model records), M3 (`search` arguments and ranking), M13 (sources), UI-1/UI-2 (per-model table, cost, export links, docs)
- New macros expected: host-format exports; measured tests v3; search by model
- Other macros impacted: M8 (model prices in `lib/llm.ts`), M9 (if scores or exports are exposed there, under a declared extension), M2/M4 (unchanged: same URIs, bytes, digests)
- Migration: per-model score storage (new migration only); `skills.score`/`score_model` need a defined meaning or a successor
- Cost: tests × number of models; exports are free (no LLM call)
- PRD sections to update: product positioning and primary audience, M7 measured tests, M3 search, scores policy, §10 Declared Limitations, declared extensions
- Risks: cost growth; a per-model table read as a guarantee (mitigated by declared tasks and task origin); exports drifting from host formats as hosts change; a competitor adding per-model scores first

**Action taken**
- [x] Owner decisions above (2026-12-19)
- [x] PRD sections updated (via /cdp:integrate; spec v3.0, status hardened, not re-frozen)
- [x] Macro prompts generated (`prompts/M15_host_exports.md`, `M16_measured_tests_v3.md`, `M18_search_by_model.md`; suites in `M17_benchmark_suites.md`)
- [ ] Implement in dedicated PRs

**Jira:** not connected — this entry is authoritative

---

## CR-8 — M16 / M17 / M8 — Lower test cost: open models via NVIDIA, benchmarks on open models, Gemini BYOK, local test app

**Date:** 2026-12-19
**Status:** APPLIED (spec v3.2, 2026-12-21) — implementation pending
**Related (added):** CR-9 (company instance: commercial models with the company's own keys).
**Related:** CR-7 (three-model reference set, BYOK unchanged), CR-6 (suites: 5 runs × 10 items per model). M16 (in progress, `claude/plug-m16-tests-v3`) makes the reference set a config value (`REFERENCE_MODELS`, every model needs a price in `lib/llm.ts`), so parts A and C fit on top of it without changing its data contract.

**Original requirement (from PRD)**
- §3 (CR-7): every skill version is tested on a reference set of three models (Claude Haiku 5.5, GPT-5 mini, one small open-weight model not chosen yet), paid by us within the $20 monthly cap. Contributors may bring their own keys (BYOK: Anthropic, OpenAI, OpenRouter).
- §3 (CR-6): a skill on a benchmark suite runs 5 × 10 items with and without the skill on each model of the reference set.
- §5 / constraints: only measured scores are shown, always with model and tasks declared; tests run in our queue (`TEST_JOBS`), never on a user's machine.

**Problem**
- **Cost.** Suites cost about $0.30–0.75 per skill on three models, roughly 25–60 skills a month within the cap (§10), while the import (CR-4) can add up to 100 skills a week. Most of that spend goes to the two commercial models.
- **Open-weight model not chosen**, and no provider for it is priced in `lib/llm.ts` (OpenRouter is priced only for Claude Haiku).
- **Coverage.** A caller on Gemini, or on a larger Claude/GPT model, gets no score for its model (§10 "Per-model coverage"). BYOK has no Google provider.
- **Users want to try a skill on their own model before adopting it**, which today needs a contributor account and a merged skill.

**Changed requirement (proposal, four parts)**

*Part A — NVIDIA API for open models.* Add `nvidia` as a provider: build.nvidia.com serves open-weight models (Llama, Qwen, Mistral, Kimi and others) over an OpenAI-compatible API (`integrate.api.nvidia.com/v1`), so the provider is a base URL and a price table in `lib/llm.ts`, no SDK. The open-weight model of the reference set is served from it.
- **Condition:** NVIDIA's API trial is reported as "for testing and evaluation, not production", with unpublished per-model rate limits (forum reports: about 40 requests/minute); production use needs an NVIDIA AI Enterprise license (NIM FAQ, forums.developer.nvidia.com). Our tests are evaluation, but they are run by a public service and their results are published. The owner reads the current terms before any production run. If they do not allow it, the same models run through OpenRouter (already a provider) or a paid NVIDIA plan.
- **Cost model:** a free tier has no price, while the constraint says every LLM call is metered. The price table records the provider's list price, or 0 with a declared "free tier" note, so spend stays measurable. The rate limit becomes a consumer setting (the queue already runs with `max_concurrency = 1`).

*Part B — benchmarks paid only on open models.* What we pay for runs on the open model(s) only, for every skill and every suite. Scores on commercial models (Claude, GPT, Gemini) come only from keys someone brings (BYOK, Part C). This replaces the paid three-model reference set of CR-7.
- **Trade-off:** a gain measured on an open model does not predict the gain on Claude or GPT (OpenSkillEval, SkillsBench, cited in CR-7). Agents run mostly on commercial models, so most catalog skills would have no score for the caller's model, and M18's "search by model" would have little to rank. Options for the owner:
  - B1: open models only, commercial scores only from BYOK (lowest cost, weakest for M18);
  - B2: open models for every skill, plus Haiku 5.5 paid for verified or most-searched skills only (middle);
  - B3: keep CR-7's three models and use NVIDIA only for the open one (Part A alone; no change to §3).

*Part C — BYOK adds Google (Gemini).* Contributors can save a Google AI key next to Anthropic, OpenAI and OpenRouter, checked on save like the others, priced in `lib/llm.ts`, stored AES-GCM encrypted as today (keys belong to the GitHub numeric id, CR-3). Optionally also `nvidia`, so a contributor can use their own NVIDIA quota.

*Part D — local test app (Python, downloadable).* A small command-line Python app that a user runs on their own machine, with their own API keys, kept only locally:
1. downloads a skill version from the hub (`fetch`, or a host-format export from M15), checking file digests against the manifest;
2. runs the with/without test on the models the user chooses (any provider they hold a key for), with the same tasks the hub uses (suite items or the skill's `evals/evals.json`);
3. prints the result with model, tasks, task origin, token cost and skill-use check, as the hub does.
- Keys never leave the user's machine and are never sent to us. The app talks to existing endpoints only (MCP `fetch`, export URLs); no new protocol.
- **Trust:** a result computed on someone else's machine is not measured by us and can be edited before it is shared. Options:
  - D1: results stay local, nothing is sent to the hub (no spec change to scores);
  - D2: users may submit a result, shown apart as "self-reported, not verified by Plug-Anything" and never used for ranking or "verified" (needs a change to the scores policy, §5);
  - D3: as D1, and a self-reported result can trigger a hub run on that model via the user's BYOK key, so the shown score is still measured by us.
- **Where it lives:** a `client/` folder in this repo or a separate repo; distribution via PyPI or a GitHub release.

*Out of scope:* running models locally inside the Worker; a hosted UI for local results; paid tiers.

**Decisions (owner, 2026-12-19)**
- DECIDED (with B3): Part A — NVIDIA serves the open-weight model of the reference set. OPEN: which model? (proposal: one from the Llama or Qwen family that is also on OpenRouter, so the fallback exists). The terms are read before the first production run.
- DECIDED (2026-12-19, replaces an earlier B3 the same day): Part B — **open models only on the public hub**. The reference set we pay for contains only open-weight models (served via NVIDIA, Part A). Anthropic, OpenAI and Google models are used only in the local app (Part D) and in a company's own instance with its own keys (CR-9). This replaces CR-7's three-model set (Haiku 5.5 and GPT-5 mini leave it).
  - Consequences to resolve at integration: M16 (#56) ships `REFERENCE_MODELS` with Haiku + GPT-5 mini: the public value becomes the open model(s) once the `nvidia` provider exists. M18 "search by caller's model" can rank only callers on an open model; others see the open-model scores, declared as such. The stop criterion (§3) is unchanged.
  - DECIDED (2026-12-20): **two open models from different families** (e.g. one Llama, one Qwen), both also available on OpenRouter as fallback. Exact models are chosen at implementation, after reading NVIDIA's terms.
  - DECIDED (2026-12-20): **contributor BYOK stays** on the public hub, at the contributor's cost: a contributor's key gives a measured score on that commercial model; we never pay for commercial models.
- DECIDED (2026-12-20): Part C — BYOK adds **Google (Gemini)** and `nvidia`.
- DECIDED: Part D — build the app with **D1**: results stay on the user's machine, nothing is sent to the hub, no change to the scores policy. D2/D3 are not taken. DECIDED (2026-12-20): it lives in **`client/` in this repo** (shares evals and suites; CI tests it next to the Worker), distributed on PyPI.

**Impact**
- Macros affected: M16 (provider and prices; reference set is already config), M17 (which models suites run on, if B1/B2), M8 (new BYOK providers and key checks), M18 (ranking coverage if B1/B2), UI-1/UI-2 (provider/model labels, "free tier" note, docs for the app)
- New macro if Part D is taken: local test client
- Migration: none for A/C (providers are strings; models live in `skill_scores`); D2 needs storage for self-reported results
- PRD sections to update: §3 reference set and test costs, §9 constraints (providers, keys, client app), §10 limitations (per-model coverage, test cost, NVIDIA terms), §5 if D2
- Risks: NVIDIA trial terms or rate limits change or forbid our use (mitigated by the OpenRouter fallback); open-only scores read as valid for commercial models (mitigated by B3, or by the per-model table that never averages); self-reported results gamed (mitigated by D1/D3); a second codebase (Python) to keep in step with the Worker's test method

**Action taken**
- [x] Owner decisions above (2026-12-19/20)
- [x] PRD sections updated (via /cdp:integrate; spec v3.2, 2026-12-21, not re-frozen)
- [x] Macro prompts generated (`prompts/M19_open_reference_set.md`, `M20_byok_google_nvidia.md`, `M21_local_test_client.md`; 2026-12-21)
- [ ] Implement in dedicated PRs

**Jira:** not connected — this entry is authoritative

---

## CR-9 — new — Company instance: one Plug-Anything inside a company for its own MCP servers and skills

**Date:** 2026-12-19
**Status:** APPLIED (spec v4.0, 2026-12-21) — implementation pending
**Related:** CR-8 (public hub measures on open models only; commercial models only locally or in a company instance). §10 "Indexing third-party MCP servers in the hub: not decided".

**Original requirement (from PRD)**
- One public hub (`pluganything.com`) for agent builders and skill creators: public catalog, no auth to use it, tests paid by us within a $20 monthly cap or by contributors' keys.
- The hub serves skills only; indexing other MCP servers is not decided (§10).

**Problem / opportunity**
- Inside a company, autonomous agents (support, sales, ops, coding) each get their own hand-wired list of MCP servers and prompts. They don't share the same tools and procedures, and nobody measures whether a procedure helps the model the company actually pays for.
- The public hub cannot measure on commercial models at our cost (CR-8). A company can, with its own keys and its own model.

**Changed requirement (proposal)**
A company runs its own Plug-Anything instance: the same code, deployed in the company's own Cloudflare account (still one Worker, routed by path). Every agent in the company connects to that one hub and sees the same resources:
1. **Company skills.** A private catalog (`skills/` in the company's own repo), with the same pipeline (format, licenses, scans) and the same SEP-2640 per-skill servers. Optional: import selected skills from the public hub, with their digests and attribution.
2. **Company MCP servers.** The instance lists the company's MCP servers in its registry (M9 already serves the MCP Registry OpenAPI `/v0.1/servers` and `server.json`), so an agent discovers them through the hub and then connects to each server directly with its own credentials. The hub only lists servers. It does not proxy their tool calls and holds none of their credentials (no new protocol, no secrets in the hub). Proxying is a possible later CR.
3. **The company's benchmark model.** `REFERENCE_MODELS` is set by the company (e.g. the Claude, GPT or Gemini model its agents run, or an open model), with the company's own API keys stored as Worker secrets. Scores on that instance are measured on that model, declared as everywhere else. The company's cap replaces ours.
4. **Access control.** Unlike the public hub, an instance must not be open: every route requires the company's identity (proposal: Cloudflare Access / the company's SSO in front of the Worker, plus a per-agent token for `/mcp`). Admin and ingest routes stay token-protected.
5. **Deployment.** A documented setup (wrangler config, required secrets, migrations, GitHub Actions) that a company runs once; no multi-tenant SaaS in this CR.

*Out of scope:* multi-tenant hosting by us, paid tiers, proxying third-party tool calls, syncing a company's private skills to the public hub.

**Decisions (owner, 2026-12-20)**
- DECIDED: the company instance is a **v1 goal**. Companies join agent builders as a primary audience (§1/§4); the stop criterion (§3) must be restated at integration to count company use too.
- DECIDED: **self-hosted only**: the company deploys the code on its own Cloudflare account with a documented guide. We hold none of its data or keys; no multi-tenant hosting.
- DECIDED: company MCP servers are **listed only** (registry), never proxied; agents connect to them directly with their own credentials.
- DECIDED: auth = **company SSO (Cloudflare Access) for people + a revocable per-agent token on `/mcp`**, with usage logged per token.
- DECIDED: keep the repo's current license. **Finding (2026-12-20): the repository has no license file** (GitHub reports none). Without one the code is all rights reserved, so no company may legally deploy it. DECIDED (2026-12-20): **MIT** for the code; `LICENSE` added at the repo root. It covers the code only: each skill in `skills/` keeps the license declared in its own `SKILL.md` and attribution (unchanged).

**Impact**
- Macros affected: M9 (registry lists non-skill servers from a config file), M0/router (auth middleware for instance mode), M12 (deploy docs for a company), M16/M17 (reference set from config: already done in M16), M3 (search over company skills; optionally over listed servers), UI-1/UI-2 (instance branding, private pages, noindex)
- New macros expected: instance mode (auth + config); company MCP server listing; company deploy guide
- Migration: a table for listed MCP servers (if not a repo file)
- PRD sections to update: §1/§4 audience and positioning, §3 (instance mode), §9 constraints (auth for instances, no proxied credentials), §10 (third-party MCP indexing decided), §11
- Risks: two modes (public, private) of one codebase drift apart; an instance exposed without auth; a company's internal tool descriptions treated as trusted (they stay data, never instructions); support cost for self-hosted deployments

**Action taken**
- [x] Owner decisions above (2026-12-20)
- [x] PRD sections updated (via /cdp:integrate; spec v4.0, 2026-12-21). Stop criterion extended (owner, 2026-12-21): 5 outside agents on the public hub OR 1 company instance in production with 3+ agents, self-reported
- [x] Macro prompts generated (`prompts/M22_instance_mode.md`, `M23_agent_tokens.md`, `M24_company_server_listing.md`, `M25_company_deploy_guide.md`; 2026-12-21)
- [ ] Implement in dedicated PRs

**Jira:** not connected — this entry is authoritative

---

## CR-10 — M19 — OpenRouter as the primary provider of the open-weight reference set

**Date:** 2026-12-24
**Status:** APPLIED (spec v4.1, frozen 2026-12-25) — config change in this PR
**Related:** CR-8 Part A (NVIDIA for open models, OpenRouter fallback).

**Original requirement (from PRD)**
§3 "scores per model": the reference set is two open-weight models "served through NVIDIA's API with OpenRouter as fallback". §9 "Reference-set providers (CR-8)": open-weight models are called through NVIDIA; OpenRouter serves the same models only if NVIDIA's terms do not allow our use. §10 "Test cost and provider terms".

**Problem (measured in production)**
- Re-test of 2026-12-23 (12:37 UTC, 3 embodied skills, 6 runs): every NVIDIA call ended with 524/504 (origin timeout > 100 s), 0 scores, about 1.5 h of queue time.
- Re-test of 2026-12-23 (21:22 UTC, `cooking/fry-an-egg`, after #69 and #71): all 4 NVIDIA runs again ended 504, each after 9–43 min; every score came from the OpenRouter fallback (text 100/62 Qwen, 100/87 GLM; behaviour 71/57 Qwen, 86/86 GLM), for about $0.01 in total. One skill took almost an hour.
- NVIDIA's free tier is too slow for our runs. With it as the primary provider, the whole catalog would take hours and still be measured on OpenRouter.

**Changed requirement**
- The two open-weight reference models are called through **OpenRouter** as the primary provider (`openrouter:qwen/qwen4-35b-a3b`, `openrouter:z-ai/glm-5.3-flash`), at OpenRouter's list prices, within the monthly cap.
- NVIDIA leaves the reference set and is not a fallback. The `nvidia` provider stays in the code for contributor keys (M20) and for company instances that choose it.
- Existing scores stay, each under the ref that produced it (rule of M16/M19: refs are never merged).

**Decisions (owner)**
- DECIDED (2026-12-24): option A, OpenRouter primary; NVIDIA removed from the reference set (option B, NVIDIA primary with a 30 s timeout, not taken).

**Impact**
- Config only: `REFERENCE_MODELS` → the two `openrouter:` refs, `REFERENCE_FALLBACKS` → empty; `docs/deploy-setup.md` → "Open-weight reference set"; `NVIDIA_API_KEY` no longer needed for the public hub.
- Cost: about $0.01 per skill for text + behaviour on both models (measured), so the current catalog costs < $0.10 per full re-test.
- PRD sections to update: §3 scores per model (provider), §9 Reference-set providers, §10 Test cost and provider terms, §11 (NVIDIA reference row kept as history).
- Risks: OpenRouter is paid (mitigated by the cap and the measured cost); a model withdrawn from OpenRouter needs a new ref with its price.

**Action taken**
- [x] Owner decision above (2026-12-24)
- [x] PRD sections updated (via /cdp:integrate; spec v4.1, 2026-12-25)
- [x] Config change (`REFERENCE_MODELS` → two `openrouter:` refs, `REFERENCE_FALLBACKS` empty; 2026-12-25)

**Jira:** not connected — this entry is authoritative

---

## CR-11 — new — Agentic Resource Discovery: be found, publish measured evaluations, evaluate skills hosted elsewhere

**Date:** 2026-12-23
**Status:** APPLIED (spec v4.2, 2026-12-23) — implemented in M26–M29
**Related:** M9 (registry and discovery), CR-7 (scores per model), CR-9 (company instance). Sources: AI Catalog 0.9 (release candidate), ARD v1.0 (2026-12-17).

**Original requirement (from PRD)**
- Discovery channels: MCP Registry sub-registry, Agent Skills Discovery index, `search`/`fetch` (§7).
- We measure only skills in our own catalog (§3). We do not compete on catalog size (§8).

**Problem / opportunity**
- ARD gives agents one way to find skills, MCP servers and agents across publishers, and public finders already run (GitHub, Hugging Face, Ora). Our hub published neither of the two files they read (404 on 2026-12-23).
- ARD overlaps with our `search`, but its `score` is relevance only and it leaves quality to third-party attestations. We found no finder publishing measured scores per skill.

**Changed requirement**
1. **Be found (M26).** One document at `/.well-known/ai-catalog.json` and `/.well-known/ard.json`: the hub, its search endpoint and every skill.
2. **Publish scores as attestations (M27).** Each measured skill links an evaluation document by digest: model, tasks, scores with and without, date. Signed with `did-web-v1` when the owner sets a key.
3. **ARD search (M28).** `POST /ard/search` over our own skills, ranked by relevance only.
4. **Evaluate skills hosted elsewhere (M29).** Find marketing skills through the finders, pin them to a commit, measure them within the existing cap and publish link + scores. Their text is never stored or re-served.

**Decisions**
- DECIDED (owner, 2026-12-23): do all four points and reopen the spec.
- DECIDED (owner, 2026-12-23): every finished external result is published, losses included; an author can ask for removal through an issue.
- DECIDED (owner, 2026-12-23): external skills are listed with license "not detected" too, because nothing is redistributed (link and scores only). The license rule of §9 still applies to anything entering the catalog.
- ASSUMED: external measurements start only by hand (admin route), never on a schedule.
- DECIDED (owner, 2026-12-23): on a company instance the new routes stay behind SSO; agent tokens do not open them, and external evaluations are off.

**Impact**
- Macros affected: M9 (cache helper takes a content type), M16 (scores also read with their date; monthly spend includes external runs), M12 (site nav, robots, sitemap, llms.txt).
- Migration: `0010_external_runs.sql`.
- PRD sections updated: §3, §7, §8, §9, §10, §11.
- Risks: AI Catalog may change before 1.0; publishing the files does not guarantee indexing; text-only tests undersell skills built around tools; authors may dispute a published result.

**Action taken**
- [x] PRD sections updated by hand following `/cdp:integrate` (spec v4.2, 2026-12-23)
- [x] Macro prompts: `prompts/M26_ard_manifest.md`, `M27_evaluation_attestations.md`, `M28_ard_search.md`, `M29_external_evaluations.md`
- [x] Implemented on `claude/gifted-einstein-svypkk`
- [ ] Owner steps in `docs/deploy-setup.md` → "ARD and external evaluations"

**Jira:** not connected — this entry is authoritative

---

## CR-12 — M28 — ARD listing and facets

**Date:** 2026-12-29
**Status:** APPLIED (spec v4.3, 2026-12-29) — implemented in M30
**Related:** CR-11 (M28 left both endpoints out).

**Original requirement (from PRD)**
§7: the hub answers ARD clients with `POST /ard/search`. M28 put `/explore` (501) and `GET /agents` (404) out of scope: both are optional in ARD v1.0 and the catalog is small.

**Changed requirement**
- `GET /ard/agents`: every skill, filtered, ordered and paged, never ranked.
- `POST /ard/explore`: counts per value of a field, over the set the search matches or the whole catalog.

**Decisions**
- DECIDED (owner, 2026-12-29): implement both now, because more skills are coming.
- ASSUMED: both cover the same skills as the search (not the hub's own entries, nor skills hosted elsewhere).
- ASSUMED: on a company instance they stay behind SSO, like the other ARD routes (CR-11).

**Impact**
- No D1 change. PRD section updated: §7.

**Action taken**
- [x] PRD section updated (spec v4.3)
- [x] Macro prompt `prompts/M30_ard_browse.md`, implemented on `claude/gifted-einstein-svypkk`
## CR-13 — M6 / M13 — No web plagiarism check for imported skills (licensed copies)

**Date:** 2026-12-29
**Status:** PROPOSED (owner delegated the decision to the orchestrating session, 2026-12-29; ready for /cdp:integrate)
**Related:** CR-2 (scan + plagiarism tools), CR-4 (curated import), M6 decision "a conversion's origin repo URLs are not checked (licensed copy)".

**Original requirement (from PRD)**
§3 Contributions: "CI pipeline: format and SEP-limit validation → license check and **plagiarism check** (against the sources the skill cites and the web) → …". §9 Pipeline checks (spike M6): plagiarism checked against the cited sources and the web through a paid search API. The plagiarism check exists so that agent-written skills are in their own words (§9 Licenses: "Agent-written skills: original wording required").

**Problem (measured)**
The first real curated import (run 52427287387, 2026-12-29, 75 skills from 4 MIT repositories) opened 4 PRs (#74–#77); `PR scan` failed on all of them partly because the web plagiarism check found the imported skills on sites that mirror the origin repositories (skills.lc, lobehub.com, skillsdirectory.com), at 53–95 % shared fingerprints. An imported skill is by definition a verbatim, licensed copy: its origin repository and commit are recorded, its bytes are checked against the origin tree, and its license is verified at that commit with the origin LICENSE kept for attribution (CR-4). Every mirror of the same origin will match it, so the check can only fail, and it measures nothing the license check has not already settled. The M6 exemption covers only the origin repository's own URLs.

**Changed requirement**
- Skills imported by the curated import (`skills/imported/…`, `PROVENANCE.json` naming the importer, origin repository + commit, license verified at that commit) **skip the web plagiarism check**. The injection and script scan (static rules + LLM pass) still runs on them unchanged.
- Every other skill (contributor PRs, agent-written skills, conversions not made by the importer) keeps the full plagiarism check against cited sources and the web.
- The exemption is decided by CI from data CI controls (folder under `skills/imported/` and the importer's bot login as PR author), never by a field a PR could set.

**Decisions (owner, delegated)**
- DECIDED (2026-12-29): exempt imported skills from the web plagiarism check only; scan unchanged.

**Impact**
- Pipeline only: `pipeline/scan.ts` / `pr-scan.yml` skip the web plagiarism step for importer PRs' `skills/imported/` folders; tests for both paths.
- PRD sections to update: §3 Contributions (pipeline line), §9 Pipeline checks and Curated import.
- Risk: a hostile source repository could host text copied from elsewhere; mitigated by the curated source list (adding a source is a reviewed PR), the license check at the origin commit and the scan.

**Action taken**
- [x] Decision (2026-12-29, delegated)
- [ ] PRD sections updated (via /cdp:integrate)
- [ ] Pipeline change in a dedicated PR (M13/M6 follow-up)

**Jira:** not connected — this entry is authoritative
