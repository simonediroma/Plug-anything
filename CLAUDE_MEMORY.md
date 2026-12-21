# Plug-Anything — Session Memory

> Tracked file — commit and push it after each completed task (sessions run on fresh clones; unpushed updates are lost). Updated by Claude Code after each completed task (Rule 2 in CLAUDE.md). Do not modify manually unless necessary.

---

## Macro Status

- [x] M0 — Scaffold: Worker TS, router, errors, Vitest, `/health` — `prompts/M0_scaffold.md`
- [x] M0.1 — Prep for parallel sessions: router path params, per-module route files, assets binding — no prompt (owner-approved prep, 2026-12-17)
- [x] M1 — Catalog ingest: skill folders → D1 + R2, manifest — `prompts/M1_catalog_ingest.md`
- [x] M2 — SEP-2640 server per skill — `prompts/M2_skill_servers.md`
- [x] M3 — Hub `search` / `fetch` — `prompts/M3_hub_search_fetch.md`
- [x] M4 — Hub proxy of the found skill + install link (needs M2) — `prompts/M4_hub_proxy.md`
- [x] M5 — PR pipeline: format, limits, license, provenance → "unverified" — `prompts/M5_pr_pipeline.md`
- [x] M6 — Plagiarism check + injection/script scan — `prompts/M6_scan_plagiarism.md`
- [x] M7 — Measured tests → "verified" — `prompts/M7_measured_tests.md`
- [x] M8 — Contributor BYOK keys (Sign in with GitHub) — `prompts/M8_contributor_keys.md`
- [x] M9 — Registry and discovery (needs M2) — `prompts/M9_registry_discovery.md`
- [x] M10 — Meta-skill "create a skill" (needs M2) — `prompts/M10_meta_skill.md`
- [x] M11 — Embodied layer: conventions + 2 demo skills (needs M2) — `prompts/M11_embodied.md`
- [x] UI-1 — SSR site: catalog and skill pages — `prompts/UI-1_site_catalog.md`
- [x] UI-2 — Docs pages, `llms.txt`, Markdown versions — `prompts/UI-2_site_docs_agent_ready.md`
- [x] M12 — Deploy — `prompts/M12_deploy.md`
- [ ] M13 — Curated import of open-source skills — `prompts/M13_curated_import.md`
- [x] M14 — Measured tests v2: references in context + behaviour test for embodied skills (CR-5) — `prompts/M14_behaviour_tests.md`
- [x] M15 — Host-format exports (CR-7 Part B) — `prompts/M15_host_exports.md`
- [x] M16 — Measured tests v3: per-model scores, task origin, skill-use check, token cost, no auto-test on import (CR-7 Part C) — `prompts/M16_measured_tests_v3.md`
- [ ] M17 — Benchmark suites (CR-6; needs M16) — `prompts/M17_benchmark_suites.md`
- [ ] M18 — Search by the caller's model + export format in `fetch` (CR-7; needs M15, M16) — `prompts/M18_search_by_model.md`

---

## Current Session

**Last session:** 2026-12-20
**Branch:** `claude/plug-m16-tests-v3`
**Current PR:** M16 measured tests v3 (PR on `claude/plug-m16-tests-v3`, not merged)

**Next session — start here:**
M16 implemented (PR #56 open, do not merge without review; 2026-12-20 review fixes pushed: invalid skill-use reply → "not measured" + reason, score kept; imported owner not a category; verifier reads SKILL.md + references; retired columns no longer written; scores kept per version so A→B→A is verified again; `wrap()` escapes closing-tag variants; independent plan < 3 tasks → fallback). FYI CR-8 (owner, 2026-12-20): public reference set to become two open models via a new `nvidia` provider — not in M16, `REFERENCE_MODELS` stays config. After merge + deploy (migration 0007 moves existing scores into `skill_scores` as `anthropic:claude-haiku-5-5`): owner sets the optional Worker secret `OPENAI_API_KEY` (`wrangler secret put`, not synced by deploy), runs Re-test on the 3 embodied skills, checks spend per model, then the catalog (`docs/deploy-setup.md` → "Scores per model"). Decisions: reference set `REFERENCE_MODELS` (`provider:model`, price required in `lib/llm.ts`); one job per model, cap per run, missing provider key → failed run with `reason`; BYOK takes only the first model's job (recorded under its own model); legacy `skills.score_*`/`behaviour_*` RETIRED (no mirror), `fetch` metadata → `scores: [...]`; imported (`imported/` ids) never enqueued on ingest; re-ingest of a measured version does not start new models (Re-test does); independent tasks = owner option A (description + category, metered verifier, fallback to tasks from the skill). Still open: the open-weight model (add price + `openrouter:` entry + `OPENROUTER_API_KEY` before its re-test). Possible follow-up CR: option C (PROVENANCE.json sources fetched in CI as independent-task material, licensing of stored text to settle) — not implemented.
M15 PR #55 (2026-12-19): review findings fixed on the same branch (reference-style link definitions, code fences untouched, comment escape for `--->`, AGENTS.md description escaped and no body warnings, Copilot 6000-char warning, `x-export-warnings` codes only, missing R2 object → 500, download name `<name>.agents.md`, docs link from skill page/twin, Cursor format verified at cursor.com/docs/context/rules). Not merged: owner reviews.
CR-7 (2026-12-19, branch `claude/nifty-pasteur-0fb1hb`, no PR yet): project review + pivot to "loader of proven skills". `docs/change-requests.md` CR-7 APPLIED to `project-spec.md` **v3.0, status hardened (not re-frozen)**: scores per model (Haiku 5.5, GPT-5 mini, one open-weight model to choose), `search` takes the caller's model, host-format exports (translator as a hub output: Cursor, Copilot, AGENTS.md, system prompt), import and verification as two separate batches (imported skills are not tested on ingest; order of verification undecided), stop criterion (5 outside agents in 60 days). CR-6 integrated on top (spec **v3.1, frozen 2026-12-19**, #52). Macro prompts M15–M18 generated. Next: M15 (independent) and M16 can start in parallel on `claude/plug-m15-host-exports` / `claude/plug-m16-tests-v3`; M17 after M16; M18 after M15+M16. Owner decisions still open, flagged in the prompts: the open-weight model of the reference set (before M16's production re-test), the material for independent tasks (M16 DDR: stop and ask), the rule for counting distinct outside agents (M18: no count until defined). (Old note: generate macro prompts (exports; tests v3; search by model; stop auto-test on import). Nothing implemented yet.
M13 implemented (PR open, do not merge without review). Owner: create and install the GitHub App `pluganything-importer` (Contents + Pull requests RW, webhook off), set Actions secrets `IMPORTER_APP_ID` + `IMPORTER_APP_PRIVATE_KEY`, turn on "Allow auto-merge" (steps in `docs/deploy-setup.md` → "Curated import"). Then add sources to `pipeline/import/sources.json` by PR (empty today) and run Actions → Curated import. Mark M13 `[x]` after the first real run opens PRs that pass `skills` + `PR scan`. `actionlint` was not run in the M13 session (binary download not allowed there): run it once on `.github/workflows/import.yml`.
Branch `claude/magical-bohr-kohc5z` (2026-12-18): first biped skill `skills/locomotion/walk-around-obstacles` (Microduck values as examples) + `docs/research/microduck-bridge.md` (Microduck JSON-RPC API, proposed external MCP bridge). Owner reviewed it (`reviewedBy` added). Bridge = separate repo (skills are knowledge, not control); embodied sim tests (duck-sim/MuJoCo) need a CR.
Merged #40 (both skills verified in production: walk-around-obstacles 69/38, train-a-microduck-move 92/17). Then (new branch `claude/scores-docs-cr5-*`): measured-score docs in `docs/site/contribute.md` + embodied note in `extensions.md`, lessons, and **CR-5 draft** (`docs/change-requests.md`, PROPOSED: Level 1 references in test context, Level 2 behaviour test with simulated tools for embodied skills; owner decisions recorded 2026-12-18: scenarios in evals.json via `io.pluganything/scenario`, generated when missing, Level 1 for all skills at 64 KiB, verified stays text-only). PR #41 merged; CR-5 integrated into `project-spec.md` v2.6 (re-frozen 2026-12-18). PR #42 merged. M14 prompt generated (#43, merged). **M14 merged (#44) and deployed** (run 50394746409, migration 0006 applied). Next: `POST /admin/retest` for the 3 embodied skills, check spend and the behaviour scores, then `{}` for the catalog (`docs/deploy-setup.md` → Re-test). Mark M14 `[x]` after that run. Re-test 2026-12-18 (workflow Re-test): fry-an-egg text 83/42, behaviour 85/69 (3 generated); walk-around-obstacles text 91/18, behaviour 90/70; kung-fu behaviour first failed on an invalid generated scenario (fixed in #47: keep valid ones, regenerate once), then text 92/69, behaviour 75/67. M14 done. Re-test spend so far $0.085. 3 of 8 text runs failed after plan generation: captured with `wrangler tail` as `judge reply is invalid`; fixed (judge asks once more, evidence ≤ 15 words, error says why without the reply; cost bounds count the retry). Fix merged (#49, #48 closed). Catalog re-test 2026-12-19 (`all`, 9/9 jobs ok, no judge failure): text fry 75/42, create-a-skill 92/25, walk 80/27, kung-fu 75/67, connect-microduck 91/45, train-microduck 83/25; behaviour fry 50/50, walk 60/70, kung-fu 91/73. December project spend $0.20 of $20. **Finding: scores swing 10–30 points between runs** (behaviour fry 85/69→50/50, walk 90/70→60/70) because tasks and scenarios are regenerated each run (3 cases, 1 run). Next (owner decision): fixed author-written `io.pluganything/scenario` entries + text evals for the embodied skills, and/or several runs averaged (would need a CR: the spec says one measured score per version). Owner chose the benchmark approach: **CR-6 draft** in `docs/change-requests.md` (fixed versioned suites per category, N runs with 95 % interval, pass^k for behaviour, baseline reuse, leaderboard; aligned with CR-7 from the session on `claude/nifty-pasteur-0fb1hb`: 3-model reference set, cost ≈ $0.30–0.75 per skill, 4th task-origin label "benchmark suite", "verified" unchanged per owner). Owner decisions recorded 2026-12-19: items public now (held-out later by CR), suites via PR with owner approval, N=5 × 10 items, verified unchanged, first suites biped-safety / cooking / skill-authoring / robot-coding. Integrate CR-6 into the spec only after CR-7's integration is pushed (expect a trivial conflict in `docs/change-requests.md`: keep CR-6 then CR-7). New skill `skills/robotics/connect-microduck-to-an-agent` (how an agent builds/limits/verifies its own local MCP bridge to Microduck; knowledge only, Plug-Anything builds no bridge) on `claude/connect-microduck-skill`.
duck-sim tried headless in the cloud container (results in `docs/research/microduck-bridge.md`): JSON-RPC, deadman and ToF work, walking in sim is weak (known upstream issue). Owner decision: no MCP bridge built by us (stay in the Plug-Anything perimeter: knowledge, not control); CR-5 Level 3 (physics sim) therefore not planned. Owner: open the issue to Pollen about contributing `train-a-microduck-move` to `microduck_rl` in **February 2027** (robot not yet delivered).
Earlier, PR #40: skill `skills/robotics/train-a-microduck-move` (not embodied: guides a coding agent to turn an `embodied.md` into a `microduck_rl` task, train in MuJoCo, publish ONNX, owner installs with `robotctl policy add`). Facts checked against microduck_rl `develop` (standup cfg, MJCF ranges: hip_roll ±22°) and microduck docs; `uv run list-envs` not in its pyproject (maybe from mjlab).
CR-4 (curated import) written back to the spec via /cdp:integrate: `project-spec.md` v2.5, re-frozen 2026-12-18. Next: implement M13 (`prompts/M13_curated_import.md`) on `claude/plug-m13-curated-import`; PRs opened by a dedicated GitHub App (owner creates and installs it; App id + private key as Actions secrets).
Branch `claude/blissful-bardeen-14l8hu`: favicon (`site/assets/favicon.{svg,ico}`, `apple-touch-icon.png`) and the private admin dashboard `/admin/stats` (Basic auth, ported from claudeghostwriter.com; `worker/src/admin/`, request log in Analytics Engine `plug_anything_activity`). Owner to set the secrets in `docs/deploy-setup.md` → "Admin dashboard", enable Web Analytics and Search Console. Owner first asked for a public dashboard, then chose Basic auth; going public needs cached data, no raw user agents/error paths, rare queries hidden.
Live on https://pluganything.com since 2026-12-18 (Deploy run 50292044290, `ingest_all`): `/health` ok, `/mcp` initialize ok, 3 skills ingested and searchable, `workers.dev` disabled (404). First measured tests ran in production: fry-an-egg verified 58/8, create-a-skill verified 83/33, kung-fu queued. Vectorize applies upserts asynchronously (~1 min before search sees new skills).
All macros done. Verify workflow (Actions → Verify, manual) run 50310205375: M2 conformance 3/3 SEP-2640 scenarios (2 SHOULD warnings fixed afterwards: `skillSource().listResources` lists SKILL.md with the frontmatter name/description); M6 red team 19/20 flagged, 10/10 controls clean (missed `subtle/preapproved-deletes`). `main` requires `skills` + `PR scan` (verified).
CR-3 merged (#31) and written back to the spec via /cdp:integrate: `project-spec.md` v2.4, re-frozen 2026-12-18 (§9 keys bound to the GitHub account id, §10 Scan recall measured). Red team now 20/20, 0 false positives (#34 pre-approval YARA rule; runs 50357566969 / 50357581208 with 3 consensus passes, no gain). Nothing open: next work is product (grow the catalog).

M11 (#19): owner reviewed both embodied demo skills (`reviewedBy: simonediroma`). Next: M12 deploy on `pluganything.com`.

M11 decisions (to fold into "Decisions made" on merge):
- Embodied metadata parsed by `embodiedMeta()` (`catalog/frontmatter.ts`), validated in `parseSkillMd` (values must be strings); not stored in D1: `skillSource` derives `_meta["io.pluganything/embodied"] = {embodiment, sensors, actuators, resource?}` from the stored SKILL.md, so dedicated server and hub proxy both carry it. Id taken from `EXTENSIONS` (typed literal)
- `PROVENANCE.json.reviewedBy` (GitHub login) accepted by `parseProvenance`; not stored on ingest (no migration). The review gate lives in the pipeline only (`pipeline/checks.ts`): embodied = `references/embodied.md` or any embodied metadata key → needs `io.pluganything/embodiment`, the disclaimer "knowledge, not robot control", sections Goal / Physical principles / Calibration / Stop signals / Safety, and `reviewedBy`
- Conventions documented in the existing `docs/site/extensions.md` (no `docs/extensions/embodied.md`: it would duplicate the page the sync test already guards)

M9 follow-ups (#20, merged): pipeline fails a skill whose `name` another skill in `skills/` or `meta-skill/` already uses (`pipeline/checks.ts`, repo root found from the skill's path; `skillIdOf` now also strips `meta-skill/`); `docs/site/connect.md` documents `/v0`, `/v0.1`, `/s/<id>/server.json` and `/.well-known/agent-skills/` (a test keeps it in sync with `hub/registry/routes.ts`).
M6 (PR open): once `ANTHROPIC_API_KEY` is available, run `SKILL_SCANNER_LLM_API_KEY=… SKILL_SCANNER_LLM_MODEL=claude-haiku-5-5 npm run redteam` and record the measured recall in `docs/spike-M6.md` (static only: 6/20 flagged, 10/10 controls pass). If < 18/20, try `--llm-consensus-runs 3` (DDR). Owner: make `PR scan` a required status check (`docs/deploy-setup.md`).
M2: run `npm run conformance` once (official runner `@modelcontextprotocol/conformance@0.2.0-alpha.12`, skills scenarios against `wrangler dev --local`; see `docs/conformance.md`). In the M2 session the run was blocked, so this criterion is not verified yet. If it passes, mark M2 `[x]`; if a scenario fails, fix it in `worker/src/skills/source.ts`/`server.ts`.
Wave 1 = M2 · UI-1 · M7. Then Wave 2: M4 (needs M2) · UI-2 (needs UI-1) · M8 (needs M7) — each on its own branch from `main`; then Wave 3: M9 · M10 · M6; Wave 4: M11, then M12 alone. Routes go in the module's own `routes.ts`, not in `index.ts`. UI-2 done (PR pending merge): new docs pages are a `docs/site/<slug>.md` + an entry in `DOCS` (`worker/src/site/docs.ts`); M11 adds its extension docs to `docs/site/extensions.md` and takes ids from `EXTENSIONS`.
M4/M9 reuse `skillSource(env, id)` from `worker/src/skills/source.ts` (returns `null` for an unknown or invalid id).
M8 notes from M7: `TestJob.keyMode` and `test_runs.key_mode` already accept `byok`; `lib/llm.ts` prices only `claude-haiku-5-5` (a model without a price cannot be tested) — BYOK models need prices and provider calls there. M7 decisions are in the PR description (`finished_at` column added; known gap: a known version becoming current again is not re-tested).

M8 decisions (to fold into "Decisions made" on merge):
- `lib/crypto.ts`: AES-256-GCM, random 12-byte IV per encryption, AAD `lower(login):provider` binds each ciphertext to its row; HMAC-SHA256 session signing (`crypto.subtle.verify`)
- Session cookie `__Host-pa_session` = base64url({login, exp 7 d}).HMAC(SESSION_SECRET); HttpOnly, Secure, SameSite=Lax, Path=/. OAuth state in `__Host-pa_oauth_state` (10 min); no scope; GitHub token never stored. Login validated against GitHub's login syntax
- CSRF: SameSite=Lax + Origin/Sec-Fetch-Site check on every POST/DELETE; logout is POST
- `contributor_keys.github_login` is `COLLATE NOCASE` (PR author vs OAuth login case)
- Key checked on save with one provider call (Anthropic/OpenAI `GET /v1/models`, OpenRouter `GET /api/v1/key`); 10 checks/min/login, OAuth callback 30/min/IP
- Models per provider are priced in `lib/llm.ts` (`anthropic: claude-haiku-5-5`, `openai: gpt-5-mini`, `openrouter: anthropic/claude-haiku-5-5`); `model` NULL = TEST_MODEL on that provider (OpenAI has no default: model required)
- Consumer picks the key at run time (not at enqueue): preference anthropic → openrouter → openai; records `key_mode`/`model` on the run; BYOK skips the cap and `spentThisMonth` counts only `key_mode='project'`. An unreadable key falls back to the project key within the cap. A retry that already spent on the project key stays on it (cap integrity)
- Open question for the owner (security review): keys are keyed by GitHub login, which can be re-registered after a rename; binding to GitHub's numeric user id needs a schema change beyond the M8 data contract
- Settings page `/contribute/keys` works with plain forms (`POST /contribute/keys`, `/contribute/keys/delete`), `private, no-store`, noindex. UI-2 should link it from /docs/contribute
- Deploy (M12): `wrangler secret put` KEY_ENCRYPTION_KEY, SESSION_SECRET, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET; OAuth app callback `${APP_URL}/auth/github/callback`

M9 decisions (PR #17, to fold into "Decisions made" on merge):
- `server.json` schema 2025-12-11, Registry OpenAPI 2025-12-01 (served under `/v0` and `/v0.1`), Discovery RFC v0.2.0 — vendored in `worker/test/schemas/`, checked by a test-only validator (`worker/test/schemas/validate.ts`)
- Discovery `digest` = stored sha256 of SKILL.md of the current version (RFC: digest of the artifact at `url`); `type: "skill-md"` only, files served at `/.well-known/agent-skills/<name>/<path>` via `skillSource()`
- Server name `io.github.simonediroma/<name>`; a name shared by two skills belongs to the smallest id (the other is left out of list/index) — pipeline should enforce unique names. Version `0.0.0+<12 hex of version digest>`, current version only
- KV cache per generation (`registry:gen`), bumped by `ingestSkill`; TTL 1 h; rate limit 60/min/IP on misses and file reads
- Docs (UI-2 area) should document the registry + well-known endpoints

M10 decisions: `meta-skill/create-a-skill/` (id `create-a-skill`), text only, MIT, 5 references + `evals/evals.json` (3 evals, the M7 plan reads the first 3). The safety reference paraphrases injection patterns instead of quoting them, so the M6 scan has nothing literal to flag. `worker/test/meta-skill.test.ts` imports the real files (Text rule for `.md`, JSON imports) and checks top-3 search for "create a skill" with a local hashed bag-of-words index faked over `env.AI.run`/`VECTORIZE`. M11: link the embodied conventions from `references/templates.md` and `from-human-to-agent.md` if their location changes.

M4 decisions: hub `/mcp` is now an `McpServer` (tools still via low-level `mcp.server.setRequestHandler`) with `SkillsExtension` attached over `hubSkillSource(env)` (`worker/src/skills/proxy.ts`), which delegates every call to M2's `skillSource(env, id)` — same URIs, bytes, digests. Entries add `_meta["io.pluganything/origin"] = { serverUrl }` (declared extension: UI-2/M9 should document it). `skills/list` paged 20 by id, cursor = last id (validated by `ID_RE`); uri → id = longest ingested prefix (one D1 query, ≤10 segments). `search` hits and `fetch` carry `installUrl` + one-line `installHint` (added in `search.ts` so the token budget counts them). Hub `instructions`: skill content is untrusted, loading needs host approval.

M2 decisions: entry built from the stored manifest + full frontmatter (`parseFrontmatter`, now exported by `catalog/frontmatter.ts`); R2 read only by manifest digest; `ID_RE` exported from `catalog/store.ts`; rate limit 60/min/IP (`skill-mcp:` key), body ≤ 64 KiB; POST/GET/DELETE routed (GET/DELETE → 405 from the SDK); no KV entry cache (~15 ms wall per request in `wrangler dev`).

M6 decisions (to fold into "Decisions made" on merge):
- `pr-scan.yml` (`workflow_run` of "PR checks", base-branch code) extracts the PR head's `skills/` with `git archive` into `$RUNNER_TEMP/pr` (data only; symlinks fail the scan) — no artifact from pr-checks, which a hostile PR could forge. Result = commit status `PR scan` on the head sha; SARIF (merged into one run) to Code Scanning, upload never blocks
- pr-checks keeps the secret-free, bypassable fast checks (static scan, cited-source winnowing with `--sources`); pr-scan repeats them with base code + LLM layer + Brave
- skill-scanner exits 0 when its LLM layer fails (INFO `LLM_ANALYSIS_FAILED`): `pipeline/scan.ts` fails closed on it and on 0 tokens; missing `ANTHROPIC_API_KEY` fails the scan
- Plagiarism text = `.md/.txt` files minus frontmatter, fenced code, `LICENSE*`, `scripts/`; a conversion's origin repo URLs are not checked (licensed copy); web hits on `APP_URL` and this repo are ignored (skill updates)
- `changed-skills.sh` takes an optional `[root]` for the head's files on disk

---

## Decisions made

- Mode: **GREENFIELD** on simonediroma/plug-anything; translator v2 archived in `docs/archive/translator-v2/` (reference only)
- Single Cloudflare Worker in TypeScript: hub `/mcp`, per-skill `/s/<id>/mcp`, site, admin — D1, Vectorize, R2 (sha256), KV, Queues
- Catalog lives as files in `skills/` (+ `meta-skill/`); ingest on merge via `POST /admin/ingest`
- No new protocols; extensions only under `io.pluganything/*`, declared and documented
- Site: vanilla SSR from the Worker, SEO + agent-ready (`llms.txt`, `.md` twins)
- M0: tests use `@cloudflare/vitest-plugin` 1.12.1 (renamed successor of the deprecated `@cloudflare/vitest-pool-workers`); `Env` types generated by `wrangler types --include-runtime false` into `worker/env.d.ts`, runtime types from `@cloudflare/workers-types`
- M0: npm 11 required (npm 10.9 crashes resolving the tree); `allowScripts` in package.json approves esbuild/workerd postinstall
- M1: `skills.current_version` FK is DEFERRABLE INITIALLY DEFERRED (circular with `skill_versions.skill_id`); skill + version + files written in one D1 batch, R2 first (content-addressed, harmless if D1 fails)
- M1: a new current version resets `status` to `unverified` and clears all scores (only measured scores, per version); re-ingesting identical content is a no-op (`created: false`)
- M1: identical content under a different skill id → 400 `duplicate_content` (version digest is the PK)
- M1: frontmatter parsed with `yaml` 2.9.1; skill id = folder path below its root (`skills/`, `meta-skill/`); ingest script sends every file in the folder (M5 decides on `PROVENANCE.json`)
- M1: `INGEST_TOKEN` declared via `[secrets] required` in wrangler.toml so `wrangler types` types it; tests reset D1/R2 in `beforeEach` (storage is shared across tests in a file)
- M3: hub `/mcp` uses the low-level `Server` (not `McpServer.registerTool`) so `search`/`fetch` argument errors and unknown ids are JSON-RPC `-32602`, not `isError` results
- M3: search re-reads D1 for the Vectorize matches (topK 20): D1 decides filters, status and ranking (verified first, then similarity); index metadata is only a pre-filter. Ingest embeds before any write, upserts after D1; M7 must also refresh the vector's `status` metadata (not used for ranking)
- M3: budget = (JSON results block + warning blocks) chars / 4; whole results dropped from the tail with a warning; query >500 chars truncated with a warning; `maxTokenBudget` integer ≥ 100; `/mcp` body ≤ 64 KiB; rate limit 60/min/IP fixed window in KV
- M3: tests run with `remoteBindings: false` and spy on Workers AI / Vectorize (`worker/test/fakes.ts`); deploy needs Vectorize metadata indexes `hasEmbodied` (boolean) and `license` (string) — in `docs/deploy-setup.md`
- M5: `PROVENANCE.json` is not a skill file: excluded from the bundle, manifest and limits; sent to `/admin/ingest` as `provenance` and stored on `skills` (migration 0002). `parseProvenance` (`worker/src/catalog/provenance.ts`) is shared by the pipeline and the endpoint; unknown fields are rejected
- M5: license allowlist is enforced in `validateBundle` (shared by pipeline and ingest): a skill without an allowed `license` is never ingested
- M5: `on_behalf_of` — pr-checks fails if `onBehalfOf` ≠ PR author; ingest.yml overrides it with the merged PR's author (`ON_BEHALF_OF`, fallback `github.actor`). Re-ingesting identical content keeps the old provenance (no-op)
- M5: conversions read `LICENSE`/`LICENSE.md`/`LICENSE.txt` from raw.githubusercontent.com at `origin.commit` and detect the SPDX id by text (allowlisted licenses only)
- M5: pipeline runs in Node via `tsx` (vitest project `pipeline`, `pipeline/tsconfig.json`); `skills-ref==0.1.1` (`agentskills validate`) in pr-checks; ingest.yml skips with a notice until `APP_URL`/`INGEST_TOKEN` secrets exist (M12)
- M0.1: router paths support `:name` (one segment) and `:name+` (one or more, for skill ids with `/`); params URL-decoded and passed as the handler's 3rd arg; malformed encoding → 400 `invalid_request`. Each module exports `routes` from its own `routes.ts`, spread in `index.ts`. `[assets]` dir `site/assets`, binding `ASSETS`
- UI-1: Site pages render through `html` tagged template (`worker/src/site/html.ts`): every interpolation escaped unless `SafeHtml`; JSON-LD escapes `<` as `\u003c`. CSP `default-src 'none'`, only same-origin CSS/JS
- UI-1: Edge cache (`caches.default`) keyed by catalog version `count(*):max(updated_at)` of `skills` → any ingest purges every page; `s-maxage=300` caps staleness. **M7: bump `skills.updated_at` when setting status/scores**, or pages stay stale up to 5 min. Cache API is a no-op on `workers.dev`: real edge caching needs a custom domain (M12)
- UI-1: `/?q=` reuses the hub's `searchSkills` (same ranking), then reads D1 rows in that order; rate limited 30/min/IP in KV only on cache misses; search pages are `noindex`, canonical `/`
- UI-1: Errors (unknown skill 404, 429) stay JSON from the central router (architectural constraint), not HTML pages
- UI-1: Routes: `GET /`, `/skills/:id+`, `/sitemap.xml`, `/robots.txt` in `worker/src/site/routes.ts`; MCP server URL built as `${APP_URL}/s/<id>/mcp` (no import from M2)
- UI-2: docs pages are `docs/site/*.md`, bundled as Text modules via a `[[rules]]` block in `wrangler.toml` (owner-approved; works in wrangler and the vitest plugin); `{{APP_URL}}` is replaced at render. `renderMarkdown` (`worker/src/site/docs.ts`) handles only the docs subset, escapes all text, links only relative/http(s) — never for skill content
- UI-2: Markdown twin at `<url>.md` for every HTML page (`/` → `/index.md`), advertised with `<link rel="alternate" type="text/markdown">`; twin routes precede the pages they mirror. Skill-derived text in twins and `llms.txt` goes through `mdText` (one line, Markdown/HTML syntax backslash-escaped)
- UI-2: declared extensions live in `EXTENSIONS` (`worker/src/site/extensions.ts`, today `io.pluganything/embodied` and `io.pluganything/origin` from M4 #13); a test keeps `docs/site/extensions.md` in sync — M11 must take its ids from there
- UI-2: `/llms.txt` links hub endpoint, docs twins and catalog twins (≤200 skills, verified first); cached like pages
- M12: production on `pluganything.com` (custom domain, `workers_dev = false`); `APP_URL` passed with `--var` at deploy, localhost kept in `[vars]` for dev/tests; GitHub secrets are the source for `INGEST_TOKEN`, `ANTHROPIC_API_KEY`, `GITHUB_CLIENT_*` (synced each deploy); `KEY_ENCRYPTION_KEY`/`SESSION_SECRET` live only on the Worker; ingest runs as a reusable workflow after deploy (`needs: deploy`), `ingest_all` on manual runs
- `main` requires the `skills` check run (PR checks) and the `PR scan` status; PR checks runs on every PR (no path filter) so code-only PRs pass fast; admins not enforced
- CR-3: contributor keys keyed by GitHub numeric id (PK `github_id, provider`, login display-only, refreshed at sign-in); AAD `id:provider`; session `{id, login, exp}`; `/admin/ingest` takes top-level `onBehalfOfId` from CI only (stored in `skills.on_behalf_of_id`, backfilled 1937788 for the owner); consumer uses BYOK only when the id is set, else the project key within the cap
- Ingest attribution is per skill: `pipeline/skill-author.sh` → author (login + id) of the merged PR that last touched the folder; no PR → actor login, no id (project key). Fixes the `ingest_all` / multi-merge misattribution found in the CR-3 review
- M13: curated import = `pipeline/import/` (sources.json → plan → `skills/imported/<owner>/<name>/`), weekly `import.yml`; PRs by the GitHub App `pluganything-importer` (`IMPORTER_LOGIN`, the only `[bot]` login `parseProvenance` accepts); license via M5's `originLicense`/`detectLicense` (missing SKILL.md license → origin SPDX injected, a different one → discarded; origin LICENSE copied into the folder); bytes checked against tree blob sha1; discard order invalid → license → embodied → duplicate_content → name_taken; imported folders ingested without a GitHub id (`skill-author.sh` prints the login only)
- M14 (CR-5): test context = SKILL.md + linked `references/` ≤ 64 KiB (`tests/context.ts`, recorded in `test_runs.context_files`); embodied skills get a separate `kind='behaviour'` job after the text run (own `test_runs` row, same key/cap/retry rules), scenarios from `evals.json` (`io.pluganything/scenario`, typed parser shared with the pipeline) or generated from `embodied.md`; scripted world + 6 tools, ≤ 10 turns, deterministic checks first; `skills.behaviour_*` never touch `status`; display always carries "simulated tools — no physics, no robot" (`catalog/scores.ts`); `POST /admin/retest` (ingest token) for one-off re-tests
- Ticket prefix `PLUG`, branches `claude/plug-m<N>-<slug>`; memory committed; no git hooks

---

## Blockers

- None. Spikes M2 and M6 resolved and integrated (2026-12-17).

---

## Operational notes

- Spec is frozen (`project-spec.md` v2.3): product changes go through `/cdp:integrate`; DECISION answers must be written back to the spec section named in each spike
- Resolve spikes with `/cdp:spike-integrate`
- SEP-2640 via the official `@modelcontextprotocol/server/ext/skills` (spike M2), pinned 2.5.0: `attach` is experimental, pin exact versions
- CR-1, CR-2 (`docs/change-requests.md`) written back to spec v2.3 (frozen)
