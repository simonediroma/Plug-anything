# Plug-Anything — Deploy Setup

> Derived from `docs/architecture-context.md` (Deploy field). The author already has a Cloudflare account; this is a first-time setup guide for this Worker.

## Decision

- **Platform:** Cloudflare Workers (single Worker) + D1, Vectorize, R2, KV, Queues, Workers AI (embeddings)
- **Strategy:** serverless; Wrangler deploy from GitHub Actions on merge to `main`
- **Budget:** no ceiling set; Workers Paid plan ($5/mo) assumed for Queues and higher limits — verify against current Cloudflare pricing
- **Region / compliance:** none declared; contributor API keys are personal data of a sort — keep them encrypted, never logged
- **Domain:** `pluganything.com` (Cloudflare zone on the same account), Worker custom domain; `workers_dev = false` so the account subdomain is never exposed

## Prerequisites

- [x] Cloudflare account with Workers Paid plan
- [x] API token, account-scoped: Workers Scripts, D1, Workers R2 Storage, Workers KV Storage, Queues, Vectorize, Workers AI (all Edit), Account Settings (Read); User Details + Memberships (Read); zone `pluganything.com`: Workers Routes + DNS (Edit)
- [ ] GitHub OAuth App (M8): homepage `https://pluganything.com`, callback `https://pluganything.com/auth/github/callback`
- [ ] GitHub Actions secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `INGEST_TOKEN` (`openssl rand -hex 32`), `ANTHROPIC_API_KEY`, `OAUTH_GITHUB_CLIENT_ID`, `OAUTH_GITHUB_CLIENT_SECRET` (GitHub forbids secret names starting with `GITHUB_`), `APP_URL` = `https://pluganything.com`, `BRAVE_SEARCH_API_KEY`

## Setup steps (done 2026-12-17)

1. Resources created: D1 `plug-anything`, R2 `plug-anything-skill-files`, KV `plug-anything-CACHE`, queue `test-jobs`, Vectorize `skills-index` (768 dims, cosine) with metadata indexes `hasEmbodied` (boolean) and `license` (string) — M3 filters return nothing without them, and they apply only to vectors upserted afterwards
2. Ids in `wrangler.toml`; custom domain `pluganything.com`, `workers_dev = false`, `preview_urls = false`
3. Migrations applied: `npx wrangler d1 migrations apply DB --remote`
4. Worker-only secrets set once: `KEY_ENCRYPTION_KEY` (`openssl rand -base64 32`), `SESSION_SECRET` (`openssl rand -hex 32`). Never rotate them casually: stored contributor keys and sessions depend on them
5. Every push to `main` runs `.github/workflows/deploy.yml`: typecheck + tests → migrations → sync `INGEST_TOKEN`, `ANTHROPIC_API_KEY`, `GITHUB_CLIENT_ID`/`SECRET` from GitHub secrets → `wrangler deploy --var APP_URL:https://pluganything.com` → health check → ingest of changed skills (`ingest.yml`, reusable). `wrangler deploy` refuses to run while any `[secrets] required` is missing
6. First deploy: Actions → Deploy → Run workflow with **ingest_all** checked (loads the catalog already in the repo)
7. Verify: `curl https://pluganything.com/health` → `{"ok":true}`; `POST /mcp` answers `initialize`

## Environment variables to set on the platform

| Variable | Where it comes from | Set on platform? |
|----------|---------------------|-------------------|
| `APP_URL` | `--var` at deploy (`https://pluganything.com`); `wrangler.toml [vars]` keeps localhost for dev/tests | [x] |
| `INGEST_TOKEN` | GitHub secret (`openssl rand -hex 32`), synced on deploy | [ ] |
| `KEY_ENCRYPTION_KEY` | generated (`openssl rand -base64 32`), Worker only | [x] |
| `SESSION_SECRET` | generated (`openssl rand -hex 32`), Worker only | [x] |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | GitHub OAuth App; GitHub secrets `OAUTH_GITHUB_CLIENT_*`, synced on deploy | [ ] |
| `TEST_MONTHLY_CAP_USD` | `wrangler.toml [vars]` (spike M7-d2) | [x] |
| `TEST_MODEL` | `wrangler.toml [vars]` (`claude-haiku-5-5`, spike M7-d1) | [x] |
| `ANTHROPIC_API_KEY` | Anthropic Console; GitHub secret, synced on deploy (M7) | [x] |
| `REFERENCE_MODELS` | `wrangler.toml [vars]`: the reference set, `provider:model` comma-separated (M16, CR-7). Each entry needs a price in `worker/src/lib/llm.ts`. Since M19 (CR-8): two open-weight models on NVIDIA, see "Scores per model" | [x] |
| `REFERENCE_FALLBACKS` | `wrangler.toml [vars]`: `ref=ref` comma-separated (M19, CR-8), the OpenRouter ref each NVIDIA ref falls back to. Both sides need a price; invalid pairs are dropped with a log line | [x] |
| `NVIDIA_API_KEY` | build.nvidia.com (NVIDIA API Catalog); optional Worker secret (`npx wrangler secret put NVIDIA_API_KEY`), not in `[secrets] required` (M19). Without it the reference runs go straight to their OpenRouter fallback | [ ] |
| `OPENAI_API_KEY` | OpenAI platform; optional Worker secret (`npx wrangler secret put OPENAI_API_KEY`) for `openai:gpt-5-mini` in the reference set (M16). Without it those runs are skipped with a recorded reason | [ ] |
| `OPENROUTER_API_KEY` | OpenRouter; optional Worker secret (`npx wrangler secret put OPENROUTER_API_KEY`) for the fallback refs in `REFERENCE_FALLBACKS` (M19). Without it a refused NVIDIA run fails with both reasons | [ ] |
| `BRAVE_SEARCH_API_KEY` | Brave Search API dashboard; **GitHub Actions secret only**, not a Worker secret (M6) | [ ] |

## PR scan (M6)

- `pr-scan.yml` runs after "PR checks" (`workflow_run`) with base-branch code and posts the **`PR scan`** commit status on the PR head. Both `PR checks / skills` (check run `skills`) and `PR scan` are **required status checks** on `main` (set 2026-12-18; admins can still override). `PR checks` runs on every PR so code-only PRs are never left waiting: a PR that renames or breaks `pr-checks.yml` then never gets a `PR scan` status and cannot merge.
- Without `ANTHROPIC_API_KEY` the scan fails closed (the LLM layer is required: static patterns miss plain-language injections, spike M6).
- SARIF goes to Code Scanning (free on public repos; private repos need GitHub Advanced Security). The upload never blocks the status.
- Scanner pin: `cisco-ai-skill-scanner==2.3.3` in both workflows; a bump re-runs `npm run redteam` (with `SKILL_SCANNER_LLM_API_KEY` and `SKILL_SCANNER_LLM_MODEL=claude-haiku-5-5` set) in the same PR.

## Curated import (M13)

`.github/workflows/import.yml` runs weekly (Mondays 04:23 UTC) and on manual dispatch. It imports skills from the repositories in `pipeline/import/sources.json` (empty at first: adding a source is a PR to that file) and opens PRs of 10–20 skills, at most 100 per run, auto-merged only when `skills` and `PR scan` are green. PRs are opened by a dedicated GitHub App: PRs opened with `GITHUB_TOKEN` would not trigger the required checks. Until both secrets exist the job skips with a notice.

1. GitHub → Settings → Developer settings → GitHub Apps → **New GitHub App** (on the account that owns the repo).
   - Name: **`pluganything-importer`**. The slug must be exactly this: PRs are authored by `pluganything-importer[bot]`, the only bot login `PROVENANCE.json` accepts (`IMPORTER_LOGIN` in `worker/src/catalog/provenance.ts`; the workflow fails if the slug differs). If the name is taken, pick another and change `IMPORTER_LOGIN` and the slug check in `import.yml` in one PR.
   - Homepage URL: `https://pluganything.com`. Webhook: **inactive** (uncheck "Active").
   - Repository permissions: **Contents: Read and write**, **Pull requests: Read and write** (Metadata: Read is added automatically). Nothing else; no account permissions, no events.
   - Where can this app be installed: **Only on this account**.
2. Create the App → **Generate a private key** (downloads a `.pem`). Note the **App ID**.
3. App page → **Install App** → only `simonediroma/plug-anything`.
4. Repo → Settings → Secrets and variables → Actions → secrets **`IMPORTER_APP_ID`** (the App ID) and **`IMPORTER_APP_PRIVATE_KEY`** (the whole `.pem`, including the BEGIN/END lines). Delete the local `.pem` afterwards. The workflow exchanges them for a 1-hour installation token (`actions/create-github-app-token`) only in the push/PR step; planning runs with the read-only `GITHUB_TOKEN`.
5. Repo → Settings → General → Pull Requests → **Allow auto-merge** on. Keep the `main` rules as they are (`skills` + `PR scan` required) and do **not** add the App to any bypass list: auto-merge must wait for both.
6. Add sources to `pipeline/import/sources.json` by PR (`{ "repo": "owner/name", "path": "optional/subdir" }`), then Actions → Curated import → Run workflow for a first run. The job summary lists candidates, discards by reason (`license`, `duplicate_content`, `name_taken`, `embodied`, `invalid`, `invalid_frontmatter`, `scan`), the PRs and an upper-bound scan + test cost against the $20 cap.

Before batching, every candidate that would be imported goes through the secret-free PR checks, so one failing skill no longer blocks a whole PR (first run, 2026-12-29: 4 PRs of 18–19 skills all failed):
- `invalid_frontmatter`: `agentskills validate` (skills-ref, same pin as pr-checks) rejects the SKILL.md, e.g. a field outside the Agent Skills spec (only `name`, `description`, `license`, `allowed-tools`, `metadata`, `compatibility`). The detail names the fields (`unexpected fields: triggers`) or a fixed label (`invalid YAML`, `invalid name`, …), never the value.
- `scan`: skill-scanner's static pass finds something at high severity or above, run twice as the PR workflows run it (bundled rules, as in pr-checks; `pipeline/rules`, as in pr-scan). The detail lists the rule ids only (e.g. `MDBLOCK_PYTHON_SUBPROCESS`).

The scanner's LLM layer and the web plagiarism check still run only in pr-scan (they need secrets), so an imported PR can still fail there. The job installs the same `skills-ref` and `cisco-ai-skill-scanner` versions as pr-checks (a test keeps the pins equal); each scan pass takes a few seconds, so a full run of 100 candidates adds about 20 minutes.

Imported skills are ingested without a GitHub id (`pipeline/skill-author.sh`): their measured tests always run on the project key within the cap, never on a contributor's BYOK key. Branches are `import/<run id>-<n>`; delete them after merge (or enable "Automatically delete head branches").

## Admin dashboard (`/admin/stats`)

Private traffic dashboard behind HTTP Basic auth (any username), ported from claudeghostwriter.com. Code in `worker/src/admin/`. Tabs: Agents & MCP (request log in Analytics Engine, dataset `plug_anything_activity`, written on every request except static files, `/health` and `/admin/*`; no full IPs (only the /24 or /48 prefix, M18), no search text), Web visitors, Cloudflare traffic, Search Console. Each tab says what is missing; nothing here blocks a deploy.

Set directly on the Worker (`npx wrangler secret put <NAME>` or Cloudflare → Workers & Pages → plug-anything → Settings → Variables and Secrets):

1. `ADMIN_PASSWORD` — the dashboard password. Without it `/admin/stats` answers 503. 10 failed logins per minute per IP lock that IP out for the minute.
2. `CF_ACCOUNT_ID` — `12457fe71648ba37ff6125b06483225b`.
3. `CF_ANALYTICS_TOKEN` — My Profile → API Tokens → Custom token with Account → Account Analytics: Read, and Zone → Analytics: Read on `pluganything.com`.
4. Web visitors tab: Cloudflare → Web Analytics → Add site `pluganything.com` (manual JS snippet, not automatic setup). Put the site tag in `CF_WEB_ANALYTICS_SITE_TAG` and the snippet's token in `CF_WEB_ANALYTICS_TOKEN` (`wrangler.toml` `[vars]`): the site then serves the beacon and widens its CSP for it.
5. Search Console tab: add the domain property `pluganything.com` in Search Console (DNS verification on Cloudflare) and submit `https://pluganything.com/sitemap.xml`. Then a Google Cloud OAuth client (type "Web application", redirect URI `https://pluganything.com/admin/google/callback`, Search Console API enabled) → secrets `GSC_OAUTH_CLIENT_ID`, `GSC_OAUTH_CLIENT_SECRET`; open `/admin/google/connect` and save the token it shows as `GSC_REFRESH_TOKEN`. The claudeghostwriter.com OAuth client can be reused by adding this redirect URI to it.

### Stop criterion: distinct outside agents (M18)

Owner rule (PR #68 review, 2026-12-23): an outside agent is a distinct pair (MCP client name `blob13`, IP prefix `blob14`). It counts once it calls `search` and then loads a skill (`skills/get`, `resources/read`, `tools/call:fetch`, each `#ok` in `blob7`, or an export download with status 200; an export row has no client name, so join it on the prefix) within 24 hours. The owner's own calls, known bots (`blob2` crawler or monitor, `cf-verified:*` signals) and CI are excluded. The Worker computes no count yet; it only logs the inputs. When counting, drop rows whose ASN (`double6`) is in `COUNT_EXCLUDE_ASNS` or whose prefix is in `COUNT_EXCLUDE_PREFIXES` (`wrangler.toml` `[vars]`, comma-separated). Set them before the 60 days start: the owner's networks and the CI clouds' ASNs. Analytics Engine keeps 3 months of data and samples at volume (`_sample_interval`), so run or export the count before day 90.

**TODO (owner note, 2026-12-23; nothing implemented):** `COUNT_EXCLUDE_ASNS` and `COUNT_EXCLUDE_PREFIXES` stay empty for now. When counting is implemented, fill them with the GitHub Actions and Cloudflare ASNs, plus the owner's own networks; the owner's networks are set as a Worker variable from the Cloudflare dashboard, never in the repo.

## Re-test after a test-method change (M14, CR-5)

From M14 on, the measured test reads `SKILL.md` plus the linked `references/`, and embodied skills also get a behaviour score. Scores measured before M14 used only `SKILL.md`, so after the deploy re-test once. The easiest way is **Actions → Re-test → Run workflow**: give a comma-separated list of ids, or `all`. It uses the `APP_URL` and `INGEST_TOKEN` secrets. Start with the embodied skills, then check the spend before running the rest. The same calls with curl, using the ingest bearer token:

```bash
curl -sS -X POST "$APP_URL/admin/retest" -H "authorization: Bearer $INGEST_TOKEN" -H "content-type: application/json" \
  -d '{"ids":["cooking/fry-an-egg","martial-arts/kung-fu","locomotion/walk-around-obstacles"]}'
```

```bash
curl -sS -X POST "$APP_URL/admin/retest" -H "authorization: Bearer $INGEST_TOKEN" -H "content-type: application/json" -d '{}'
```

Each skill gets a new text run per reference model (M16). An embodied skill then queues its own behaviour run per model. Both count against `TEST_MONTHLY_CAP_USD`, and anything over the cap waits for the next month as usual. An upper bound for a behaviour run is `estimateBehaviourCost` (`worker/src/tests/budget.ts`).

## Scores per model (M16, CR-7)

Each new version is tested once per model of `REFERENCE_MODELS`, each run checked against `TEST_MONTHLY_CAP_USD` on its own: over the cap, the remaining models wait for the next month and finished ones keep their scores. A model whose provider has no project key, and no fallback, is skipped (`test_runs.reason`). Skills from `skills/imported/` are **not** tested on ingest: measure them as a separate batch with the Re-test workflow.

### Open-weight reference set (M19, CR-8)

**CR-10 (2026-12-24, spec v4.1): OpenRouter is the primary provider.** `REFERENCE_MODELS = "openrouter:qwen/qwen4-35b-a3b,openrouter:z-ai/glm-5.3-flash"`, `REFERENCE_FALLBACKS = ""`, secret `OPENROUTER_API_KEY` (`NVIDIA_API_KEY` is no longer needed by the public hub). Why: in both production re-tests of 2026-12-23 every NVIDIA call timed out (524/504, 9–43 min per run before the fallback), while the OpenRouter fallback measured fry-an-egg on both models (text and behaviour) for about $0.01. The `nvidia` provider, its fallback logic and `OPEN_REASONING` stay in the code for contributor keys and company instances. The text below describes the M19 setup and is kept as history.

The public hub no longer pays for commercial models: the reference set is two open-weight models from different families, called through NVIDIA's OpenAI-compatible API (`https://integrate.api.nvidia.com/v1/chat/completions`, secret `NVIDIA_API_KEY`):

| Reference ref | Family | OpenRouter fallback | OpenRouter price (USD / M tokens, in / out) |
|---|---|---|---|
| `nvidia:qwen/qwen4-35b-a3b` | Qwen (Alibaba) | `openrouter:qwen/qwen4-35b-a3b` | 0.02 / 0.15 |
| `nvidia:z-ai/glm-5.3-flash` | GLM (Z.ai) | `openrouter:z-ai/glm-5.3-flash` | 0.042 / 0.184 |

Both were picked from the live catalogs (`GET https://integrate.api.nvidia.com/v1/models`, `GET https://openrouter.ai/api/v1/models`) on **2026-12-21**: each is listed on both under the same id, with tool calling on OpenRouter (behaviour tests need it). NVIDIA's API is a free trial tier, so its price is 0 with `freeTier: true` in `PRICES`, and every surface shows it: "(free tier)" next to the token cost on the skill page, its Markdown twin and `search`, `freeTier: true` on the score in `fetch` metadata (all through `catalog/scores.ts`). Known limit: the label follows today's `PRICES`, it is not stored with the run, so if NVIDIA later gets a price, older free-tier scores lose the label. Refs keep each provider's own name: the same model on NVIDIA and on OpenRouter is two refs and two score rows, never merged.

**Fallback.** When NVIDIA answers 401, 403 or 404, answers 429 twice (one metered retry), times out twice (408, 504, Cloudflare's 524 when NVIDIA takes more than 100 s, or our own 90 s request timeout, reported as 504; one metered retry), or `NVIDIA_API_KEY` is missing, the run starts over, plan included, on its `REFERENCE_FALLBACKS` ref, as a **new run with its own `test_runs` row**. The refused NVIDIA run is closed as `failed` with its own reason, tokens and cost (e.g. `nvidia refused (429)`), so spend per model stays exact; the fallback run is recorded under the ref that answered, with the reason on its row (e.g. `fallback from nvidia:qwen/qwen4-35b-a3b: nvidia refused (429)`). The refused run's reason says which (`nvidia refused (403)`, `nvidia unavailable (524)`). Any other 5xx or a network error is neither: the queue retries on NVIDIA. Every failed run records a reason: other provider errors as `nvidia error: provider_error (402)` (e.g. when trial credits end), failures of the runner itself as `run error: …` (e.g. `run error: generated plan is invalid: plan truncated at max tokens`; the plan is asked for once more first, and the reason is `plan truncated at max tokens`, `plan has no JSON` or `plan JSON has wrong shape`, never the reply), a superseded version as `skipped: this version is no longer current`. Replies the provider stopped at the cap (finish reason `length` / `max_tokens`) are counted on the run, e.g. `2 replies cut at the 2000-token cap` on its `reason`, so a cut reply never reads as a model error. Each open-weight ref is called at its lowest documented reasoning level (`OPEN_REASONING` in `worker/src/lib/llm.ts`, same in `client/`): NVIDIA Qwen `chat_template_kwargs.enable_thinking: false`, NVIDIA GLM `reasoning_effort: "low"` (GLM documents no off switch), OpenRouter `reasoning: {effort: "low"}`; sources in `docs/lessons.md`. Every provider call of the runner is capped at `MAX_OUTPUT_TOKENS` = 2000 output tokens (`worker/src/tests/consumer.ts`, same value in `client/`). The fallback run is checked against the cap at its own (paid) price; a fallback never falls back again. Without a fallback configured, a refused run fails with the reason, as before. `REFERENCE_FALLBACKS` accepts only pairs naming the same model id on both sides, one per reference ref (duplicates and mismatches are dropped with a log line). The queue stays serial (`max_concurrency = 1`): NVIDIA's free-tier rate limits are unpublished.

Existing Claude Haiku 5.5 and GPT-5 mini scores stay, each under its model. The PR scan's LLM pass (`pipeline/scan.ts`) still uses Claude Haiku 5.5: it is not the reference set.

**Owner step after the M19 merge, before any production re-test:**

1. read NVIDIA's current API terms (the trial is "for testing and evaluation");
2. confirm the two models above (or change both `REFERENCE_MODELS` and `REFERENCE_FALLBACKS`, with prices, in one PR);
3. set the secrets: `npx wrangler secret put NVIDIA_API_KEY` and `npx wrangler secret put OPENROUTER_API_KEY`;
4. run Re-test on the 3 embodied skills, then check the spend per model (query below) before the rest of the catalog;
5. run Re-test on every skill ingested between the deploy and step 3: their runs failed with `skipped: no project key for …`, and re-ingesting does not enqueue a version that already has a run (`SELECT DISTINCT skill_id FROM test_runs WHERE reason LIKE '%no project key%' AND created_at >= '<deploy date>'`). Setting the keys before the merge avoids this step.

Changing a model: add its price to `PRICES` in `worker/src/lib/llm.ts` (a model without one is rejected when a run starts), update `REFERENCE_MODELS` and `REFERENCE_FALLBACKS`, deploy.

After the M16 deploy (migration 0007 moves existing scores to `skill_scores` under `anthropic:claude-haiku-5-5`): set `OPENAI_API_KEY`, run Re-test on the 3 embodied skills, check the spend per model (`SELECT model, SUM(cost_usd) FROM test_runs WHERE finished_at >= date('now','start of month') GROUP BY model`), then the rest of the catalog. Re-ingesting an already-tested version does not start runs on new models; only Re-test does.

## ARD and external evaluations (M26–M29, CR-11)

After the deploy that includes migration `0010_external_runs.sql`:

1. Signing key (optional; without it manifests are unsigned): `npm run --silent ard-key | npx wrangler secret put ARD_SIGNING_KEY`. The key is not shown and is not kept anywhere else. To rotate it, run the command again; the cached catalog can carry old signatures for up to an hour.
2. Check the live files with the official tool (`ards-project/ard-spec`, `conformance/bin/conformance-test`): `publisher pluganything.com`, then `registry https://pluganything.com/ard`.
3. Measure the external skills. Start with one and check its cost in `external_runs.cost_usd` before the rest; all runs share the $20 monthly cap with our own tests:

   ```bash
   curl -X POST https://pluganything.com/admin/external-test -H "Authorization: Bearer $INGEST_TOKEN" \
     -d '{"ids":["github/awesome-copilot/skills/email-drafter"]}'
   ```

   `{}` enqueues the whole list; a version already measured or waiting is skipped unless `"force": true`. Results appear on `/evaluations`.
4. Get into GitHub's Agent Finder: it does not crawl our files. Its index is the public catalog `github/agentfinder-catalog`: skills are added by pull request (one JSON file per skill under `catalog/simonediroma/`, see its `CONTRIBUTING.md`), and MCP servers are imported from the GitHub MCP Registry (`api.mcp.github.com`), not from the general public MCP Registry (checked 2026-12-23).

To refresh the list: `npm run discover`, review the diff, put what is not a marketing skill under `exclude` in `pipeline/external/config.json`, run it again, open a PR. A changed skill is a new version and is "not measured yet" until step 3 runs again.

## Company instance (M22, CR-9)

The same Worker runs as a self-hosted company instance. Three Worker variables turn it on; the public hub leaves them unset:

| Variable | Value |
|----------|-------|
| `INSTANCE_MODE` | `company`. Unset or exactly `public` = the open public hub. Any other value (`Company`, `company `, a typo) answers `500 instance_misconfigured` on every request, so a typo never opens the instance |
| `ACCESS_TEAM_DOMAIN` | The Zero Trust team domain, e.g. `acme.cloudflareaccess.com` (or `https://acme.cloudflareaccess.com`; `http` or a path is refused) |
| `ACCESS_AUD` | The Access application's Audience (AUD) tag |

- **The Access application must cover the whole hostname** (path empty, every subdomain the Worker serves). Static assets (`site/assets`) are served before the Worker runs, so only Access protects them, and a path-limited application would leave routes reachable from outside Access.
- Every request, `/health` included, must carry a valid `Cf-Access-Jwt-Assertion`: RS256 against `https://<ACCESS_TEAM_DOMAIN>/cdn-cgi/access/certs` (cached in KV ≤ 1 h; on a missing entry or an unknown `kid` at most one fetch a minute, failed or not, and 401 meanwhile), `aud` contains `ACCESS_AUD`, `exp`/`nbf` hold with a 60 s clock-skew leeway, `iss` is the team domain. Otherwise `401 unauthorized`. A missing or invalid `ACCESS_TEAM_DOMAIN`/`ACCESS_AUD` fails closed: every request answers `500 instance_misconfigured`. Any other failure in the check (network, KV) answers `500 internal` in the central error format.
- In the company's `wrangler.toml`:
  - keep `workers_dev = false` and `preview_urls = false`: Access does not cover `*.workers.dev` or preview URLs, so the static assets (and anything Access alone protects) would be public there;
  - set `run_worker_first = true` under `[assets]`, so the Worker's gate also covers the static files. This is the recommended default for company instances: defence in depth if the Access application is ever path-limited. The public hub keeps assets first.
- **Who opens what (owner rule, PR #62 review).** A person signed in through Access (SSO, a JWT with an email) opens every route; an `Authorization` header they send is ignored. An Access **service token** (`CF-Access-Client-Id` + `CF-Access-Client-Secret`, Service Auth policy) on its own opens `/health` only. The one exception is CI (owner decision, PR #62): `POST /admin/ingest` and `POST /admin/retest` accept a service token **together with** the `INGEST_TOKEN` bearer (`Authorization: Bearer <INGEST_TOKEN>`); without it, or with a wrong one, they answer `401`. Every other route answers `401` to a service token. Agents open their routes with their own agent token (below).
- **Per-agent tokens (M23).** Each autonomous agent gets its own revocable token, so one agent can be seen and cut off without touching the others:
  - Issue: a person signed in through Access opens `/admin/agents`, enters the agent's name (1–80 characters) and copies the token shown (`pa_agt_…`). It is shown once: only its SHA-256 hash is stored. Service tokens and agent tokens cannot open `/admin/agents`.
  - Send: the agent adds `Authorization: Bearer pa_agt_…` to every request. The token opens the agent routes only: `/mcp`, `/s/<id>/mcp`, the registry (`/v0/…`, `/v0.1/…`, `/s/<id>/server.json`), `/.well-known/agent-skills/…` and the exports (`/skills/<id>/export/<format>`). Since the Access application covers the whole hostname, the agent also sends a shared service token so the request gets past Access; the agent token is still required, and a revoked one is `401` with or without the service token.
  - Failed attempts (malformed, unknown or revoked token) are limited to 30 a minute per IP, then `429 rate_limited`. Successful requests are not counted.
  - Revoke: **Revoke** on `/admin/agents`. It takes effect on the next request (checked in D1 every time). Revoked rows stay for audit; there is no delete.
  - Usage: every request made with a token is logged in Analytics Engine `plug_anything_activity` with the token id in `blob11` (never the token) and, on MCP routes, the MCP methods in `blob7`. `last_used_at` is updated about once a minute (best-effort: concurrent requests can write more often).
  - An Access Bypass application on the agent routes would let agents skip the service token; the agent token (or a person's JWT) is then the only check on those paths.
  - The public hub ignores `Authorization` and has no `/admin/agents` (404).
- The site is private: every response is `X-Robots-Tag: noindex` and `Cache-Control: private, no-store`, `robots.txt` is `Disallow: /`, `sitemap.xml` and `llms.txt` answer 404, and the edge cache (`caches.default`) is never used.
- `/admin/stats` keeps its Basic auth on top of Access.

## Cost check

- Estimated cost at current scale: Workers Paid base ($5/mo) + LLM test spend up to `TEST_MONTHLY_CAP_USD`.
- PR scan: Brave Search $5 / 1,000 queries, ≤ 5 queries per skill (≤ $0.025 per PR; the $5 monthly credit covers ~200 PRs) + Haiku tokens on the project key, reported per PR in the job summary.
- Re-check once usage is known.

## Rollback procedure

`npx wrangler rollback` to the previous deployment (or `npx wrangler deployments list` and roll back by id). D1 migrations are forward-only: write a new migration to undo.

## Notes

- Vectorize dimensions must match the embedding model chosen in M3 (768 for `@cf/baai/bge-base-en-v1.5`).

## Benchmark suites (M17)

Suites live in `benchmarks/<name>/<version>/suite.json` and are bundled at deploy; a version runs only with `approvedBy` set (by the owner, on review), and never changes once approved (a change is a new version). A skill is measured on a suite once its `SKILL.md` declares `io.pluganything/benchmark`; its ingest then runs the suite on every reference model.

- `SUITE_RUNS` (runs per item) and `SUITE_ITEMS` (items of each kind) are Worker variables in `wrangler.toml`, 1..20.
- **TODO (2026-12-29): after the first suite pass looks right, raise SUITE_RUNS to 5 (CR-6).** The first pass runs 1 run per item to check items and cost; a changed `SUITE_RUNS` measures the suite baseline again.
- Spend per suite run: sum of `suite_units.cost_usd` for its `run_id`; the baseline's own cost is in `suite_baselines.cost_usd`.
- Re-test (Actions → Re-test) takes an optional `models` input to run only some reference models.
