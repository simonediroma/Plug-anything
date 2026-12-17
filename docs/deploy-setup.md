# Plug-Anything — Deploy Setup

> Derived from `docs/architecture-context.md` (Deploy field). The author already has a Cloudflare account; this is a first-time setup guide for this Worker.

## Decision

- **Platform:** Cloudflare Workers (single Worker) + D1, Vectorize, R2, KV, Queues, Workers AI (embeddings)
- **Strategy:** serverless; Wrangler deploy from GitHub Actions on merge to `main`
- **Budget:** no ceiling set; Workers Paid plan ($5/mo) assumed for Queues and higher limits — verify against current Cloudflare pricing
- **Region / compliance:** none declared; contributor API keys are personal data of a sort — keep them encrypted, never logged
- **Domain:** platform-provided `*.workers.dev` subdomain for now

## Prerequisites

- [ ] Cloudflare account with Workers Paid plan
- [ ] CLI installed: `npm i -D wrangler`
- [ ] Authenticated: `npx wrangler login`
- [ ] GitHub repo secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `INGEST_TOKEN`
- [ ] GitHub Actions secrets for the PR scan (M6): `ANTHROPIC_API_KEY` (same project key as M7; skill-scanner LLM layer, `claude-haiku-5-5`), `BRAVE_SEARCH_API_KEY` (web plagiarism check; without it that step is skipped with a notice), `APP_URL` (hits on the hub itself are ignored)

## Setup steps

1. Create resources: `npx wrangler d1 create plug-anything`, `npx wrangler r2 bucket create plug-anything-skills`, `npx wrangler kv namespace create CACHE`, `npx wrangler queues create test-jobs`, `npx wrangler vectorize create skills-index --dimensions=768 --metric=cosine`, then its filter indexes (M3 `search` filters return nothing without them, and they apply only to vectors upserted afterwards): `npx wrangler vectorize create-metadata-index skills-index --property-name=hasEmbodied --type=boolean`, `npx wrangler vectorize create-metadata-index skills-index --property-name=license --type=string`
2. Paste the returned ids into `wrangler.toml`
3. Apply migrations: `npx wrangler d1 migrations apply DB --remote`
4. Set secrets: `npx wrangler secret put INGEST_TOKEN`, `KEY_ENCRYPTION_KEY`, `ANTHROPIC_API_KEY` (project key for measured tests, M7)
5. Domain: none for now
6. First deploy: `npx wrangler deploy`
7. Verify: `curl https://<worker>.workers.dev/health` → `{"ok":true}`

## Environment variables to set on the platform

| Variable | Where it comes from | Set on platform? |
|----------|---------------------|-------------------|
| `APP_URL` | `wrangler.toml [vars]` | [ ] |
| `INGEST_TOKEN` | generated locally (`openssl rand -hex 32`) | [ ] |
| `KEY_ENCRYPTION_KEY` | generated locally (`openssl rand -base64 32`) | [ ] |
| `TEST_MONTHLY_CAP_USD` | spike M7-d2 | [ ] |
| `TEST_MODEL` | `wrangler.toml [vars]` (`claude-haiku-5-5`, spike M7-d1) | [ ] |
| `ANTHROPIC_API_KEY` | Anthropic Console (secret, M7) | [ ] |
| `BRAVE_SEARCH_API_KEY` | Brave Search API dashboard; **GitHub Actions secret only**, not a Worker secret (M6) | [ ] |

## PR scan (M6)

- `pr-scan.yml` runs after "PR checks" (`workflow_run`) with base-branch code and posts the **`PR scan`** commit status on the PR head. Make both `PR checks / skills` and `PR scan` **required status checks** on `main`: a PR that renames or breaks `pr-checks.yml` then never gets a `PR scan` status and cannot merge.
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
