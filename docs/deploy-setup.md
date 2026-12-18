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
| `BRAVE_SEARCH_API_KEY` | Brave Search API dashboard; **GitHub Actions secret only**, not a Worker secret (M6) | [ ] |

## PR scan (M6)

- `pr-scan.yml` runs after "PR checks" (`workflow_run`) with base-branch code and posts the **`PR scan`** commit status on the PR head. Both `PR checks / skills` (check run `skills`) and `PR scan` are **required status checks** on `main` (set 2026-12-18; admins can still override). `PR checks` runs on every PR so code-only PRs are never left waiting: a PR that renames or breaks `pr-checks.yml` then never gets a `PR scan` status and cannot merge.
- Without `ANTHROPIC_API_KEY` the scan fails closed (the LLM layer is required: static patterns miss plain-language injections, spike M6).
- SARIF goes to Code Scanning (free on public repos; private repos need GitHub Advanced Security). The upload never blocks the status.
- Scanner pin: `cisco-ai-skill-scanner==2.3.3` in both workflows; a bump re-runs `npm run redteam` (with `SKILL_SCANNER_LLM_API_KEY` and `SKILL_SCANNER_LLM_MODEL=claude-haiku-5-5` set) in the same PR.

## Cost check

- Estimated cost at current scale: Workers Paid base ($5/mo) + LLM test spend up to `TEST_MONTHLY_CAP_USD`.
- PR scan: Brave Search $5 / 1,000 queries, ≤ 5 queries per skill (≤ $0.025 per PR; the $5 monthly credit covers ~200 PRs) + Haiku tokens on the project key, reported per PR in the job summary.
- Re-check once usage is known.

## Rollback procedure

`npx wrangler rollback` to the previous deployment (or `npx wrangler deployments list` and roll back by id). D1 migrations are forward-only: write a new migration to undo.

## Notes

- Vectorize dimensions must match the embedding model chosen in M3 (768 for `@cf/baai/bge-base-en-v1.5`).
