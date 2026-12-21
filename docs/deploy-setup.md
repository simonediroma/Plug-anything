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
| `REFERENCE_MODELS` | `wrangler.toml [vars]`: the reference set, `provider:model` comma-separated (M16, CR-7). Each entry needs a price in `worker/src/lib/llm.ts` | [x] |
| `OPENAI_API_KEY` | OpenAI platform; optional Worker secret (`npx wrangler secret put OPENAI_API_KEY`) for `openai:gpt-5-mini` in the reference set (M16). Without it those runs are skipped with a recorded reason | [ ] |
| `OPENROUTER_API_KEY` | OpenRouter; optional Worker secret, only once an `openrouter:` model (the open-weight model, not chosen yet) is in `REFERENCE_MODELS` (M16) | [ ] |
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
6. Add sources to `pipeline/import/sources.json` by PR (`{ "repo": "owner/name", "path": "optional/subdir" }`), then Actions → Curated import → Run workflow for a first run. The job summary lists candidates, discards by reason (`license`, `duplicate_content`, `name_taken`, `embodied`, `invalid`), the PRs and an upper-bound scan + test cost against the $20 cap.

Imported skills are ingested without a GitHub id (`pipeline/skill-author.sh`): their measured tests always run on the project key within the cap, never on a contributor's BYOK key. Branches are `import/<run id>-<n>`; delete them after merge (or enable "Automatically delete head branches").

## Admin dashboard (`/admin/stats`)

Private traffic dashboard behind HTTP Basic auth (any username), ported from claudeghostwriter.com. Code in `worker/src/admin/`. Tabs: Agents & MCP (request log in Analytics Engine, dataset `plug_anything_activity`, written on every request except static files, `/health` and `/admin/*`; no IPs, no search text), Web visitors, Cloudflare traffic, Search Console. Each tab says what is missing; nothing here blocks a deploy.

Set directly on the Worker (`npx wrangler secret put <NAME>` or Cloudflare → Workers & Pages → plug-anything → Settings → Variables and Secrets):

1. `ADMIN_PASSWORD` — the dashboard password. Without it `/admin/stats` answers 503. 10 failed logins per minute per IP lock that IP out for the minute.
2. `CF_ACCOUNT_ID` — `12457fe71648ba37ff6125b06483225b`.
3. `CF_ANALYTICS_TOKEN` — My Profile → API Tokens → Custom token with Account → Account Analytics: Read, and Zone → Analytics: Read on `pluganything.com`.
4. Web visitors tab: Cloudflare → Web Analytics → Add site `pluganything.com` (manual JS snippet, not automatic setup). Put the site tag in `CF_WEB_ANALYTICS_SITE_TAG` and the snippet's token in `CF_WEB_ANALYTICS_TOKEN` (`wrangler.toml` `[vars]`): the site then serves the beacon and widens its CSP for it.
5. Search Console tab: add the domain property `pluganything.com` in Search Console (DNS verification on Cloudflare) and submit `https://pluganything.com/sitemap.xml`. Then a Google Cloud OAuth client (type "Web application", redirect URI `https://pluganything.com/admin/google/callback`, Search Console API enabled) → secrets `GSC_OAUTH_CLIENT_ID`, `GSC_OAUTH_CLIENT_SECRET`; open `/admin/google/connect` and save the token it shows as `GSC_REFRESH_TOKEN`. The claudeghostwriter.com OAuth client can be reused by adding this redirect URI to it.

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

Each new version is tested once per model of `REFERENCE_MODELS` (today Claude Haiku 5.5 and GPT-5 mini), each run checked against `TEST_MONTHLY_CAP_USD` on its own: over the cap, the remaining models wait for the next month and finished ones keep their scores. A model whose provider has no project key is skipped (`test_runs.reason`). Skills from `skills/imported/` are **not** tested on ingest: measure them as a separate batch with the Re-test workflow.

Adding the open-weight model: add its price to `PRICES` in `worker/src/lib/llm.ts` (a model without one is rejected when a run starts), append `openrouter:<model>` to `REFERENCE_MODELS`, set `OPENROUTER_API_KEY`, deploy.

After the M16 deploy (migration 0007 moves existing scores to `skill_scores` under `anthropic:claude-haiku-5-5`): set `OPENAI_API_KEY`, run Re-test on the 3 embodied skills, check the spend per model (`SELECT model, SUM(cost_usd) FROM test_runs WHERE finished_at >= date('now','start of month') GROUP BY model`), then the rest of the catalog. Re-ingesting an already-tested version does not start runs on new models; only Re-test does.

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
- Agents, CI (`/admin/ingest`, Re-test) and health checks reach the instance with an Access **service token** (`CF-Access-Client-Id` + `CF-Access-Client-Secret` headers; add a Service Auth policy to the application). Per-agent tokens on `/mcp` come with M23.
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
