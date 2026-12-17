# Plug-Anything — Deploy Setup

> Generated from `architecture-context.md` (Deploy field). The author already has a Cloudflare account: this is a reference for provisioning the project's resources, not a provider choice.

## Decision

- **Platform:** Cloudflare (Pages for `site/`, Workers for `worker/`)
- **Strategy:** serverless; deploy with Wrangler from GitHub Actions on merge to `main`
- **Budget:** not set — Workers Paid plan (~5 USD/month) needed for Queues; LLM test costs are separate (see `project-spec.md` §9)
- **Region / compliance:** EU users (GDPR) — D1 location hint `weur`; privacy policy needed before accounts/payments go live (`project-spec.md` §10)
- **Domain:** platform subdomain (`*.pages.dev` / `*.workers.dev`) for now; custom domain later, with the Worker on route `<domain>/api/*`

## Prerequisites

- [ ] Cloudflare account with Workers Paid plan
- [ ] Stripe account (test mode first)
- [ ] CLI: `npm i -D wrangler`
- [ ] Authenticated: `npx wrangler login`

## Setup steps

1. Create D1: `npx wrangler d1 create plug-anything --location weur` → put the id in `wrangler.toml`
2. Create R2: `npx wrangler r2 bucket create plug-anything-artifacts`
3. Create KV: `npx wrangler kv namespace create CACHE` → id in `wrangler.toml`
4. Create Queue: `npx wrangler queues create plug-anything-tests`
5. Set secrets: `npx wrangler secret put <NAME>` for each secret below
6. Apply migrations: `npx wrangler d1 migrations apply DB --remote`
7. Deploy Worker: `npx wrangler deploy`; deploy site: `npx wrangler pages deploy site --project-name plug-anything`
8. Stripe: add webhook endpoint `<APP_URL>/api/billing/webhook` for `checkout.session.completed`
9. Verify: `curl <worker-url>/api/health` → `{"ok":true}`

## Environment variables to set on the platform

| Variable | Where it comes from | Set on platform? |
|----------|---------------------|-------------------|
| `SESSION_SECRET` | `openssl rand -hex 32` | [ ] |
| `KEY_ENCRYPTION_KEY` | `openssl rand -base64 32` | [ ] |
| `OPENAI_API_KEY`, `META_API_KEY`, `OPENROUTER_API_KEY` | provider dashboards | [ ] |
| `GITHUB_TOKEN` | GitHub fine-grained token, public repos read-only | [ ] |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe dashboard | [ ] |
| `APP_URL`, `EMAIL_FROM`, `FREE_TESTED_CONVERSIONS`, `FREE_COST_CAP_USD` | `[vars]` in `wrangler.toml` | [ ] |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | GitHub Actions secrets for deploy | [ ] |

## Cost check

- Cloudflare: Workers Paid ~5 USD/month covers Workers, D1, KV, Queues at low volume; R2 free tier 10 GB.
- LLM tests: free tests and gallery tests are paid with project keys — cap them (`FREE_COST_CAP_USD`, gallery weekly budget).

## Rollback procedure

`npx wrangler rollback` (Worker, previous version); Pages: promote the previous deployment from the dashboard. D1 migrations are forward-only: fix with a new migration; D1 Time Travel (`npx wrangler d1 time-travel restore`) for data.

## Notes

- `KEY_ENCRYPTION_KEY` must never change without a re-encryption migration: losing it makes every stored user key unreadable.
- Verify the email sending binding available on the account (see M5 Doubt-Driven Review).
