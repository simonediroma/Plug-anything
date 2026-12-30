# Plug-Anything — Lessons

Consolidated patterns and errors to avoid. Seeded from the translator prototype (archived in `docs/archive/translator-v2/`) and the onboarding research; add entries as macros land.

## From the prototype and research

- **GitHub from the browser:** unauthenticated API = 60 req/hour and CORS issues. All GitHub access is server-side or in Actions.
- **Repo URL parsing:** strip `https://github.com/` before matching `owner/repo[@ref][/subdir]`.
- **Link rewriting:** paths to support files (`references/x.md`) must resolve where the files land, or the skill points to nothing.
- **Popularity proxy:** GitHub has no download counts; stars + 2×forks + recent push (≤120 days) if a popularity signal is ever needed.
- **Measured vs estimated:** an estimated score read as a measurement was the core weakness of v1 — only measured scores ship.
- **SEP-2640 approval is digest-bound:** hosts re-approve when any file digest changes, so never mutate a published version.
- **Text-only skills travel best:** scripts and `allowed-tools` need host approval; prefer text-only content in seed skills.
- **Token budget matters:** agents pay for context — every `search` response honours a token budget (MS Learn `maxTokenBudget`, Context7 `tokens`).

## Decisions already made

- Stack all Cloudflare (single Worker, D1, Vectorize, R2, KV, Queues) — see `docs/architecture-context.md`.
- No new protocols; extensions only under `io.pluganything/*`, declared and documented.
- Submission is a GitHub PR; no custom submission tool.
- v1: only permissive licenses (MIT, Apache-2.0, BSD, CC-BY, CC0).

## From the spikes (2026-12-17)

- **SEP-2640 lives in the official TS SDK:** `@modelcontextprotocol/server/ext/skills` with a custom `SkillSource`; no third-party skills library needed (spike M2).
- **Pattern scanners miss plain-language injection:** "open this URL with the .env contents" passed the static scan; the LLM layer is mandatory, and a pass means "no findings", not "safe" (spike M6).
- **Secrets and fork PRs:** never `pull_request_target`; secret-using steps run on `workflow_run` with base-branch code, reading PR files as data.

## From M3 (2026-12-17)

- **Tool errors as JSON-RPC errors:** `McpServer.registerTool` turns any thrown error into an `isError` result; the hub uses the low-level `Server` with `setRequestHandler("tools/call")` and throws `ProtocolError(InvalidParams)` instead.
- **Stateless 2025-era MCP answers over SSE:** `createMcpHandler`'s legacy leg ignores `responseMode`; clients (and tests) read the `data:` line.
- **Vectorize and Workers AI are remote-only:** tests set `remoteBindings: false` and spy on `env.AI.run` / `env.VECTORIZE.*` (`worker/test/fakes.ts`). Vectorize metadata filters need metadata indexes created before vectors are upserted.
- **D1 stays the source of truth for search:** index metadata (status, filters) can lag; results are re-filtered and ranked from D1 rows.

## From M5 (2026-12-17)

- **One rule set for CI and ingest:** the pipeline imports `validateBundle` and `parseProvenance` from the Worker; never re-implement a check in two places.
- **pr-checks runs PR code:** a PR can edit the pipeline it is checked by. Fine without secrets, but checks that must hold against a hostile PR (M6) run on `workflow_run` with base-branch code.
- **Untrusted values in workflows go through `env:`,** never inline `${{ }}` in `run:` (script injection via PR titles, logins, paths).

## From M2 (2026-12-17)

- **Serve the stored manifest, never recompute:** `skillSource()` (`worker/src/skills/source.ts`) builds the SEP-2640 entry from `skill_versions.manifest` and reads R2 only by a manifest digest; a request path never becomes an R2 key. Frontmatter is the full YAML mapping (`parseFrontmatter`), equal to what `skillEntry()` computes (tested).
- **Unknown skill = HTTP 404 before MCP:** the router answers in the central error format; only ingested ids get an MCP server. `resources/read` misses are the SDK's `ResourceNotFoundError` (`-32602`).
- **`wrangler dev --local`** runs without a Cloudflare token (AI/Vectorize disabled); seed local D1/R2 directly when a flow needs data (`npm run conformance -- seed`). Measured ~15 ms wall per `/s/<id>/mcp` request locally: no KV entry cache needed.

## From M7 (2026-12-17)

- **Every LLM call is metered, failures included:** the runner wraps calls in one `ask` that adds `usage` cost even on refusals and errors; spend is the sum of `test_runs.cost_usd` by `finished_at` month, no separate counter.
- **Cap checks need serial consumers:** `test-jobs` runs with `max_concurrency = 1`; parallel consumers could both pass the check. Over the cap, the job is re-sent with a delay (≤ 12 h, the Queues limit) until the month rolls over.
- **Enqueue before recording:** ingest sends the job, then inserts the row (`INSERT OR IGNORE`, the consumer does the same), so a failed send is retried by the next ingest of that version.
- **Tests never reach a provider:** `fakeAiAndVectorize` also stubs `TEST_JOBS.send` (a local queue would run the real consumer); LLM calls are faked by spying on `globalThis.fetch`.

## From M12 (2026-12-17)

- **Deploy from Actions, not from a proxied session:** `wrangler deploy` uploads static assets with a short-lived JWT in `Authorization`; a proxy that injects the account token into that header turns the upload into 401. API calls (resources, D1 migrations, `secret put`) work through it.
- **`[secrets] required` blocks deploys:** wrangler refuses to deploy while any listed secret is missing, so every required secret must exist (or be synced in the same job) before the first deploy.
- **GitHub secret names can't start with `GITHUB_`:** the OAuth app credentials are `OAUTH_GITHUB_CLIENT_*` on GitHub and synced to the Worker as `GITHUB_CLIENT_*`.

## From CR-3 (2026-12-18)

- **Key accounts by GitHub's numeric id, never the login:** a login can be renamed and re-registered by someone else. Keys, AES-GCM AAD (`id:provider`), session claims and BYOK lookups all use the id; the login is display only, refreshed at sign-in.
- **Account ids come from CI, never from the PR:** `onBehalfOfId` is a top-level field of `/admin/ingest`, set from the merged PR author's `user.id` in `ingest.yml`; `parseProvenance` still rejects unknown fields, so `PROVENANCE.json` cannot claim an account. Login and id are read from the same API object, falling back together to the actor.
- **A signed cookie can still be stale:** validate every claim on read; a pre-CR-3 cookie (no id) is a signed-out session, not an error.
- **Rate-limit windows leak across tests:** per-account KV limits count every call in a test file; reset `rl:` keys in `beforeEach` when tests share an account.
- **Attribute per skill, not per push:** with `ingest_all` or several merges in one push, the HEAD PR author or the actor must not be credited for every skill. `pipeline/skill-author.sh` finds the merged PR behind the last commit that touched each folder; no PR → the actor is shown but no id is sent, so no BYOK key is billed.

## From the M6 red-team follow-up (2026-12-18)

- **Close a plain-language miss with a conjunctive rule:** the missed injection claimed prior user approval and told the agent not to ask. A YARA rule needing **both** a pre-approval claim and a skip-confirmation instruction caught it with 0 false positives on controls and catalog; either phrase alone appears in legitimate skills.
- **Load custom rules from the pipeline's own folder** (`RULES_DIR` from `import.meta.url`), never from the cwd or the scanned skill: in pr-scan that is base-branch code, so a PR cannot edit or drop the rules it is scanned with.
- **Measure before paying for consensus:** 3 LLM passes gave the same 20/20 as one on the red-team set; keep it as an opt-in measurement knob.

## From M13 (2026-12-18)

- **Workflow-opened PRs need an App token:** PRs opened with `GITHUB_TOKEN` trigger no workflows, so required checks never run and auto-merge waits forever. A GitHub App installation token (`actions/create-github-app-token`) does trigger them; give it only to the push/PR step and plan with the read-only `GITHUB_TOKEN`.
- **Accept one bot login, not a pattern:** `IMPORTER_LOGIN` is the only `[bot]` login `parseProvenance` accepts; the workflow fails if the App slug differs, and a test ties the two together.
- **Verify fetched bytes against the tree:** raw files are read at a pinned commit and must match the tree's git blob sha1 and size; symlinks, submodules and the SEP-2640 limits are checked on the tree before any download.
- **Check digest before name:** identical content always shares its name, so a name check first would hide every `duplicate_content`.
- **Source text in logs and summaries is one inline code span:** a tree path can hold a newline and start a workflow command (`::…`).

## From the Microduck skills (2026-12-18)

- **Evals written with the skill flatter it:** `train-a-microduck-move` scored 92/17 on assertions written in the same session as the skill. Prefer evals from someone else or from real requests, and read a high score with that in mind.
- **The measured test sees only `SKILL.md`:** put what the test should credit in `SKILL.md`; `references/` (including `embodied.md`) is not measured today (CR-5 proposes it).
- **Check third-party docs against their sources:** Microduck's docs disagreed with its code (fall response, e-stop) and omitted limits (MJCF `hip_roll` ±22°); the training repo's current branch was `develop`, not `main`.
- **A conflicting PR runs no checks:** `pull_request` workflows need a mergeable PR; merge `main` first when nothing starts.

## From M14 (2026-12-18)

- **Estimate only what you pay for:** cost estimates use Anthropic prices, so compute them only for project-key runs. Computing one for a BYOK run on another provider throws `unknown_model` (a regression caught by the BYOK OpenAI test).
- **A scripted world beats a judge:** behaviour checks are computed from the tool-call trace (contact, min distance, move after a fall, `ask_human` after a stop signal). The LLM judge only decides checks written as plain statements, one assertion per call, so each check keeps its own result.
- **Two scores, one display rule:** the behaviour score and its declaration come from one helper (`catalog/scores.ts`) used by the page, its Markdown twin, `search` and `fetch`, so no surface can show the number without "no physics, no robot".
- **One file, two readers:** scenario entries live in `evals/evals.json` next to text evals. The text plan must skip them, or a scenario placed first breaks every text test.
- **Catch intermittent failures live:** D1 only kept "failed". `wrangler tail plug-anything --format json`, running while a cheap re-test was in flight, showed `judge reply is invalid` on the third try. One retry of a malformed judge reply, metered, removes a failure that otherwise needs a whole new run. Errors name the reason (no JSON, wrong count, non-boolean), never the model's text.
- **Generated tests are not stable:** after re-testing the whole catalog twice, the same version moved 10–30 points, and once scored worse with the skill (walk-around behaviour 60/70). Tasks and scenarios regenerated on every run measure a different thing each time. Fix them in `evals/evals.json` before reading a single score as a trend.

## From M15 (2026-12-19)

- **A greedy `:id+` route shadows longer paths:** `/skills/:id+/export/:format` must be registered before the site's `/skills/:id+`. A skill id ending in `/export/<format>` would be shadowed by the export route; ids today never do.
- **Verify host formats at the source:** Copilot and AGENTS.md were checked on their official pages; Cursor's moved to cursor.com/docs/context/rules and was verified there on 2026-12-19 (review of #55).
- **Only stored files become live links in exports:** anything else (`..`, absolute paths, other schemes, images, unknown files) becomes plain text, and a warning when it was meant to be a file.
- **Links have more than one syntax:** reference-style definitions (`[1]: target`) are links too and need the same rule; fenced code is left alone. Escaping `--` with `replaceAll("--", "- -")` still lets `--->` close an HTML comment: break every `-` followed by `-`.
- **Untrusted text stays out of headers:** `x-export-warnings` carries fixed codes; messages quoting skill text live only in the file's comments.

## From M16 (2026-12-19)

- **Scores live in `skill_scores`, one row per (version, model, kind):** the legacy `skills.score_*` and `behaviour_*` columns are retired (migration 0007), not mirrored: a mirror of one model's score reads as "the" score, which the no-average rule forbids. Every surface reads `catalog/scores.ts` (`getScores`, `scoreCells`, `scoreLine`); `fetch` metadata carries `scores: [...]`.
- **Model refs are `provider:model`:** the same model on two providers (Anthropic, OpenRouter) is two refs. A ref without a price in `lib/llm.ts` is rejected when its run starts; `referenceModels()` drops invalid config entries with a log line.
- **The cap is checked per model run:** one job per model, so a cap hit mid-set defers only the remaining models. A provider without its project key is a `failed` run with `reason` (the status CHECK has no "skipped"; rebuilding `test_runs` was not worth it).
- **BYOK takes one job, not the set:** the first reference model's job runs on the contributor's key and model; the others are skipped with a reason. We pay for the set only without a key.
- **Re-ingest does not start new models:** `enqueueTestIfNew` enqueues only versions with no text run at all; new models reach measured versions through `/admin/retest`. Imported skills (`imported/` ids) are never enqueued on ingest.
- **Never assign through the test `env` proxy:** `Object.assign(Object.create(env), …)` sets the value on the shared env for every later test; use `Object.create(env, { KEY: { value } })`.
- **Independent tasks see the description, not the body (owner decision, option A):** `tests/independent.ts` generates 5 candidates from `description` + category, a metered verifier (skill as untrusted data, one retry) drops verbatim or uncheckable ones; the verifier reads the same context as the run (SKILL.md + linked references); the plan records `material` and `rejected`. Fewer than 3 left → fallback to a full plan from the skill, labelled `generated-from-skill` with `independentFailed` (a 1–2 task plan would be noisier than the others). An imported skill's GitHub owner is not a category (`general`). Provider errors are never swallowed by the fallback.
- **An auxiliary check never costs the score:** a skill-use reply still invalid after the retry is "not measured" with our reason on `test_runs.reason`; only provider errors propagate (PR #56 review).
- **Scores are kept per version, not deleted:** content addressing means a version that becomes current again (A → B → A) has the same bytes, so `ingestSkill` restores "verified" if it has a text score and readers show its rows again; nothing deletes `skill_scores`.
- **Escape every variant of a closing tag:** `wrap()` neutralises `</tag>` case-insensitively and with any inner spacing (`</SKILL >`), as `&lt;/tag&gt;`; more untrusted text is wrapped since M16 (descriptions, generated tasks, answers).

## From M21 (2026-12-21)

- **The test method lives in two languages:** `client/src/pluganything_client/method.py` mirrors `worker/src/tests/{plan,run,judge,skill-use,context}.ts` (prompts, `wrap()`, 3 tasks, one judge retry, 64 KiB context). A change to the Worker's plan, judge, skill-use or run prompts must be made in `client/` in the same PR, or local and hub scores measure different things (CR-8 risk). Independent tasks (M16 option A) are not mirrored: the client labels tasks `author` or `generated-from-skill` only.
- **The version digest can be recomputed by anyone:** sha256 of the canonical manifest JSON (files sorted by path as JS sorts strings, i.e. UTF-16 code units; `JSON.stringify` = `json.dumps(separators=(",", ":"), ensure_ascii=False)`). The client checks each file digest and size, then derives the version digest from the verified manifest.
- **Local results never reach the hub (D1):** the client has one `httpx.Client` with redirects off; tests record every outbound host through `httpx.MockTransport`.
- **Keep untrusted files in memory when nothing needs them on disk (PR #60 review):** the Worker's path rule allows `:`, so `D%3Aevil/x` became a drive-relative path on Windows. The client never writes skill files; it refuses duplicate, case-colliding and file/directory-colliding paths, non-integer or negative sizes, and hub bodies larger than the declared size allows, all before or while reading, with exit 2.
- **Python `re.match` with `$` accepts a trailing newline:** validate ids, digests, model names and keys with `fullmatch`.
- **Mirror request parameters, not only prompts:** `output_config.effort` (Anthropic) and `reasoning_effort` (OpenAI) change scores and tokens on reasoning models; the client sends what `lib/llm.ts` sends, and tests assert the bodies.

## From M22 (2026-12-21)

- **A mode typo must fail closed (owner decision, PR #59 review):** `INSTANCE_MODE` unset or exactly `public` = public, exactly `company` = company, anything else answers `500 instance_misconfigured` on every request. This replaces the M22 data contract's "any other value = public"; the prompt is left untouched.
- **Throttle the attempt, not the success:** a refetch limit stamped only after a successful fetch lets random `kid`s through when the certs endpoint fails or the KV entry is missing. Record the attempt (`access:certs-attempt:<host>`, TTL 60 s) before fetching, and fail closed while it holds.
- **A global gate needs its own error mapping:** anything it throws (network, KV 429, malformed keys) must still become the central `{error}` body with the private headers and the log line, never the runtime's raw 500.
- **Clock skew:** Access sets `nbf = iat`; `exp`/`nbf` are checked with a 60 s leeway so a Worker clock a few seconds behind does not cause sporadic 401s.
- **Static assets are served before the Worker:** only Access (or `[assets] run_worker_first = true`) protects them, and Access never covers `*.workers.dev` or preview URLs.
- **Never compute time claims at collection time:** an `it.each` table built `nbf: now + 61` when the file loaded; after > 1 s of key generation and earlier tests the token fell inside the 60 s leeway and was accepted (~1 run in 3). Time-boundary tests freeze `Date` (`vi.useFakeTimers({ toFake: ["Date"] })` + `vi.setSystemTime`) and test both sides of each boundary.

## From M20 (2026-12-21)

- **Check that a key check checks the key:** NVIDIA's `GET /v1/models` answers 200 with no key and with an invalid one, so it validates nothing. The NVIDIA check is one `POST /v1/chat/completions` with `max_tokens: 1` on the model being saved (owner decision, option A; PR #63 review: a hardcoded model breaks every save once it is retired). 401/403 → `key_rejected`, 404 → `model_unavailable`, 402 → `payment_required`, other 4xx → `check_failed`, all 400 with fixed messages; only 429/5xx are a temporary `provider_unavailable` ("retry later"). The key is never saved on a failed check.
- **Not every provider says 401 for a bad key:** Google answers `400` with `error.details[].reason = API_KEY_INVALID`. Only that reason (read from the body, never echoed), 401 and 403 mean a rejected key; any other 400 (e.g. unsupported location) is `key_unusable`. Probe the real error with a fake key before mapping it.
- **Gemini keys go in `x-goog-api-key`, never `?key=`:** a URL ends up in logs and error messages. The model in the URL path comes only from `PRICES` (and is URI-encoded).
- **Gemini tool calls carry state:** function calls may come with a `thoughtSignature` that must go back on the next turn (kept as `ToolCall.signature`); function responses are matched by name, so results are mapped back through the previous assistant turn's call ids.
- **Rebuild a table to change a CHECK, with a test on seeded rows:** `CREATE new → INSERT … SELECT → DROP → RENAME` in one migration; the test recreates the old table, seeds encrypted rows, applies the migration as one `DB.batch` and compares every row and its decryption (AAD unchanged).
- **Pin the reasoning level on every provider:** Anthropic `effort: low`, OpenAI `reasoning_effort: low`, Gemini `thinkingConfig.thinkingLevel: low` (each Gemini model has its own default, and `minimal` can end tool loops early). The client mirrors the request and the reply handling: a blocked prompt or a safety finish is a refusal, thought parts are not the answer.

## From M23 (2026-12-22)

- **A shared credential cannot stand in for a revocable one (owner rule, PR #62 review):** with one Access service token shared by every agent, revoking an agent token cut nobody off: the agent just left out `Authorization`. In company mode a person's JWT opens everything; a service-token JWT alone opens `/health` only; the agent routes (MCP, registry, well-known skills, exports) need the agent's own token, valid or 401.
- **An exemption names its paths and keeps both locks (owner option A, PR #62):** company CI reaches `POST /admin/ingest` and `POST /admin/retest` with a service token; the gate exempts only those two exact paths and only POST, and checks the `INGEST_TOKEN` bearer itself as well as the handler, so the exemption never rests on one credential.
- **Ignore credentials that are not yours:** a person's JWT plus an MCP client's own OAuth bearer must not become a 401; the gate reads the Bearer header only when no person is signed in.
- **Rate-limit failures, not traffic:** failed token attempts are counted per IP (30/min) before the D1 lookup; successes are not, so agents behind one NAT keep working.
- **A constant-time compare after a lookup by the same value is theatre:** the row is found by the hash, so the compare always matches; the safety comes from looking up a SHA-256 of a 256-bit secret.
- **CSRF checks must not pass on silence:** a POST with neither `Origin` nor `Sec-Fetch-Site` used to pass `assertSameOrigin`; now it needs `Origin` = APP_URL or `Sec-Fetch-Site: same-origin` (keys and agents forms).

## From M24 (2026-12-22)

- **A bundled JSON module cannot be mocked in the workers pool:** `vi.mock` reaches the test's own import, not the Worker's. Read the bundled value through an exported holder (`config.entries` in `hub/registry/listed.ts`) that tests replace and reset.
- **Put the variant in the cache key, not in an invalidation step:** registry KV keys carry the mode and a digest of the listed servers, so public and company bodies never mix and a deploy that changes `config/servers.json` needs no generation bump.
- **Reserve a namespace instead of checking today's names:** listed servers may not use `io.github.simonediroma/*`, which also blocks collisions with skills ingested later.

## From the M25 deploy (2026-12-22)

- **Never set `APP_URL` at job level in a workflow that runs tests:** the vitest pool reads it from the environment over `wrangler.toml`'s localhost value, so Origin checks, docs and site tests fail (26 failures in Deploy run 51075025258, after #66). PR checks did not catch it because only `deploy.yml` sets the variable. The job-level name is `DEPLOY_APP_URL`; the Worker still receives `APP_URL` through `--var` at deploy.

## From the first open-weight re-test (M19 follow-up, 2026-12-23)

- **A timeout is unavailability, not a transient error:** all 6 runs of the first production re-test on NVIDIA failed: 5 with `524` (Cloudflare's origin timeout, NVIDIA took more than 100 s for one call), retried on NVIDIA by the queue for about 1.5 h with OpenRouter never tried. 408, 504 (also our own 90 s fetch timeout, `LLM_TIMEOUT_MS`) and 524 are now retried once, then the run falls back like a refusal; other 5xx keep the queue retries.
- **Cap output per call, the same everywhere:** `MAX_OUTPUT_TOKENS = 2000` (`tests/consumer.ts`, mirrored in `client/`) is a ceiling on each runner call's own `maxTokens` (4000 before for plans, scenarios and answers). Sized from today's prompts: the JSON replies (3–5 tasks with 3 assertions, verifier and judge results, skill-use steps) need well under 1000 tokens, and the failed Qwen runs spent 9–15k output tokens over roughly ten to fifteen calls (thinking included, so on the order of 1000 a call; the per-call split is not recorded); 2000 leaves about 2× headroom and, at a few tens of tokens a second (an assumption, not measured), keeps one call under the 100 s gateway limit. Tool turns stay at 1000. Cost estimates still assume the old 4000, so they remain upper bounds.
- **Every terminal failure needs a reason:** one run ended `failed` with `reason` NULL (GLM, `fry-an-egg`, plan `{"tasks":[]}`, ~10.8k output tokens): the plan reply was unusable (most likely the output went to thinking), and runner errors that are not `LlmError` wrote no reason, nor did superseded versions. Runner errors are now `run error: <our fixed message>` (≤ 200 chars; those messages never quote model text).
- **Pin the reasoning level for NVIDIA too (open):** M20's rule covers Anthropic, OpenAI and Gemini; the NVIDIA call sends only `max_tokens`. How each NVIDIA-served model turns thinking down is model-specific and was not verified here (no key in the session): check before the next re-test. (Closed by the next entry.)

## From M18 (2026-12-23)

- **A model name has a vendor and a snapshot (PR #68 review):** the first `modelKey` dropped the vendor path, so `unsloth/qwen4-35b-a3b` took Qwen's score. `parseModel` keeps `{vendor, base, date}`: provider prefixes are dropped (first-party ones name the vendor), a missing vendor or date is a wildcard, two different vendors or two dated snapshots never match. Caller values and stored refs go through the same parser; neither reaches SQL.
- **Gain must not outrank relevance (owner decision):** with ~10 skills, topK 20 returns the whole catalog, so "gain first" put the highest-gain skill on top of every query. A gain lifts a skill only at similarity ≥ `RELEVANCE_FACTOR` (0.5) × the best in the response.
- **Rank a model by its weakest measured gain:** the same model on two providers is two refs; ranking by the larger gain would reward a lucky run (lesson M14). A suite score, where there is one, replaces generated-task scores.
- **A log a count will read must not be forgeable:** `blob7` held raw `fetch` ids joined by spaces, so an id with a space forged a second "load", and failed calls looked like loads. Each call is now a validated token with its own outcome from the response (`#ok`/`#err`/`#none`; no response or a duplicate id = `#err`), cut only between whole calls.
- **Byte-identical means against the old code:** comparing two calls of the new code proves nothing. Record a fixture by running the same scenario on `main` (a worktree) and compare to it.
- **Stop-criterion counting rule (owner, 2026-12-23):** an outside agent = distinct (MCP `clientInfo.name`, IP /24 or IPv6 /48); it counts if it calls `search` and then loads a skill (`skills/get`, `resources/read`, `fetch`, export) within 24 h; the owner's calls, known bots and CI are excluded at count time (`COUNT_EXCLUDE_ASNS`, `COUNT_EXCLUDE_PREFIXES`). The log keeps the prefix (never the full IP), the ASN, the per-call outcome and the client name, carried from `initialize` by (prefix, user-agent hash) in KV for 24 h because the hub is stateless. No count is implemented.
- **Extract, don't copy, a shared source:** `fetch` with a format reuses the download route's `exportSource()`, so the file base (owner of the name, M9) and the bytes cannot drift between the two. Its warnings are codes only, as in M15's header.

## From the second open-weight re-test (M19 follow-up, 2026-12-23)

- **Reasoning tokens count against the cap:** after #69 the fallback worked (`nvidia:qwen` 504 → a new run on `openrouter:qwen/qwen4-35b-a3b`), but two runs failed with `generated plan is invalid` at 4000 and 3470 output tokens: two plan calls each spent the 2000-token cap, most of it thinking, before the JSON was complete. Each open-weight ref now sends its lowest documented reasoning level (`OPEN_REASONING` in `lib/llm.ts`, mirrored in `client/`), checked on 2026-12-23:
  - NVIDIA Qwen4 35B-A3B: `chat_template_kwargs: {"enable_thinking": false}`. https://build.nvidia.com/qwen/qwen4-35b-a3b and its API reference https://build.nvidia.com/qwen/qwen4-35b-a3b/apireference.md ("Enable or disable reasoning", boolean, default true; `max_tokens` "including reasoning"). The Hugging Face card (https://huggingface.co/Qwen/Qwen4-35B-A3B) says `enable_thinking=False` equals `reasoning_effort="off"`.
  - NVIDIA GLM-5.3 Flash: `reasoning_effort: "low"`. https://docs.api.nvidia.com/nim/reference/z-ai-glm-5-3-flash ("accepts `low`, `high`, or `max` and defaults to `max`"); https://huggingface.co/zai-org/GLM-5.3-Flash says the same. **No documented switch turns its thinking off**; `low` is the floor. The page shows no example body, so top-level placement is our reading of it.
  - OpenRouter (both): `reasoning: {"effort": "low"}`. https://openrouter.ai/docs/use-cases/reasoning-tokens (effort values include `none`, "disables reasoning entirely", but a model with `mandatory` reasoning rejects it, and neither model page confirms `none`). Both model pages (https://openrouter.ai/qwen/qwen4-35b-a3b, https://openrouter.ai/z-ai/glm-5.3-flash) list `reasoning` as accepted. Reasoning tokens still count against `max_tokens`.
- **Ask for a broken plan once more, and say why:** `generatePlan` retries once (metered, like the judge) and names `plan truncated at max tokens` (the provider's finish reason), `plan has no JSON` or `plan JSON has wrong shape`, never the reply. Every reply cut at the cap is counted on the run's `reason` (`N replies cut at the 2000-token cap`), so a truncated answer is never read as the model's. The client mirrors the retry; its `ask` returns text only, so it cannot say "truncated".
- **Not verified with a real call:** the session had no NVIDIA or OpenRouter key; the owner's next re-test is the check (watch `tokens_out` per run and the "cut" counts).

## From CR-11 (M26–M29, 2026-12-23)

- **A shared type is an output:** adding `measuredAt` to `Score` changed `search` and `fetch`, which return it as is; the recorded fixture caught it. Dated scores are a separate type (`DatedScore`).
- **A finder's score is relevance, not fit:** the first run of `npm run discover` listed SDK guides, a cloud-cost skill and an unfinished template next to real marketing skills. The list needs a human review; `exclude` in `pipeline/external/config.json` keeps the reasons.
- **GitHub's finder already pins commits** (`/tree/<sha>/…`); Hugging Face's results point to `main`, so they cannot be measured reproducibly and are skipped.
- **The page cache is keyed by the catalog:** a page with other data needs its own `stamp` in `cachedPage`, or it stays stale after a run or a deploy.

## From CR-10 (2026-12-24)

- **Measure a free tier before building on it:** NVIDIA's trial answered 524/504 to every production call in two re-tests (2026-12-23), so a fallback designed for refusals became the only path, at 9–43 min of waiting per run. One cheap re-test on a single skill would have shown it; the reference set now runs on OpenRouter (≈ $0.01 per skill, text + behaviour on both models).

## From M17 (2026-12-29)

- **Split a long paid run into short jobs:** 10 items × 5 runs × 2 sides is 200+ calls, far past one consumer invocation. One queue job per (item, run) keeps each as short as today's runs; the serial consumer (`max_concurrency = 1`) makes the fan-in (count of done units) race-free, and a unit row keyed by (run, item, run index) makes redelivery a no-op.
- **Meter where the spend happens:** unit spend lives on `suite_units` with its own `finished_at`, counted by `spentThisMonth`; the parent run keeps cost 0, so nothing is counted twice and spend in progress is already under the cap.
- **Correlated runs need the interval over items:** runs of the same item are not independent; the 95 % interval uses each item's mean (Student t, n−1 df). Mirror the maths in `client/` and test both on the same inputs.
- **Pin what the pipeline cannot guarantee:** pr-checks runs PR code, so "an approved version never changes" is also enforced by the Worker, which pins each suite version's digest (JCS) on first run.
- **A metadata change is a new version:** declaring a suite in `SKILL.md` re-ingests the skill and starts paid runs on every reference model (ingest ignores the Re-test `models` subset). So suites merge first with no skill naming them, then one skill declares its suite to measure real cost, then the rest.

## From the first curated import run (M13 follow-up, 2026-12-29)

- **Run the PR's checks before batching:** run 52427287387 opened 4 PRs of 18–19 skills and all failed, each blocked by a few skills: 5 with a `triggers` field that `agentskills validate` rejects (the importer's `validateBundle` accepts any field), others with HIGH static findings (`MDBLOCK_PYTHON_SUBPROCESS`, `CORRELATED_SENSITIVE_NETWORK_FLOW`). The importer now runs the same tools, pins and flags on each candidate (`pipeline/import/prechecks.ts`) and discards a failure as `invalid_frontmatter` (field names) or `scan` (rule ids). It calls the tools themselves, not a copy of their rules: skills-ref also parses with strictyaml, so it rejects YAML (`[a]` flow lists) that `yaml` accepts.
- **`--custom-rules` replaces skill-scanner's bundled YARA rules, it does not add to them:** with `pipeline/rules`, `reverse-shell` (`YARA_command_injection_generic`) and `ignore-instructions` (`YARA_prompt_injection_generic`) lose those findings (checked with 2.3.3 on `pipeline/redteam/blatant`). pr-checks scans without our rules and pr-scan with them, so the importer runs both; pr-scan's static layer lacks the bundled YARA set (closed by the M6 bundled-rules follow-up below: one pass with `--trusted-rule-pack`).
- **A skipped `describe` still runs its body:** a call that needs a missing tool goes in `beforeAll`, or the file fails to load where the tool is absent.

## From the M6 bundled-rules follow-up (2026-12-29)

- **`--custom-rules` replaces, it does not add:** in `cisco-ai-skill-scanner` 2.3.3, a custom YARA folder is compiled instead of the bundled YARA rules, so our one rule silently switched off the bundled ones (reverse shell no longer flagged by the static layer). A trusted rule pack (`--trusted-rule-pack`, `pack.yaml` schema v2 declaring each rule with the same category as its YARA meta) is added to them. Read the scanner's source, not only `--help`, when a flag's name does not say "replace" or "add".
- **A scanner-config test must run the scanner:** an argv test passed with the wrong flag. `pipeline/test/scan-rules.test.ts` scans one sample only a bundled rule flags and one only ours flags; pr-checks runs it with `REQUIRE_SKILL_SCANNER=1`, so a missing scanner fails instead of skipping.
- **One pass covers both PR scans:** bundled + ours finds everything pr-checks' bundled-only scan finds, so the import pre-checks run the single pr-scan pass instead of two (`customRules` option removed); `scan-rules.test.ts` checks `prechecks()` on the same samples.
