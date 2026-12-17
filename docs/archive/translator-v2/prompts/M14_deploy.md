# M14 — Deploy Setup

## Context
Depends on: M13 complete (application builds and runs locally). Expected state: `docs/deploy-setup.md` exists with the confirmed deploy decision.

## Objective
Provision the Cloudflare resources described in `docs/deploy-setup.md`, deploy Worker and site from GitHub Actions on merge to `main`, and get them reachable at a public URL.

## Acceptance criteria
- [ ] Deploy completes following `docs/deploy-setup.md` step by step
- [ ] `GET /api/health` returns `{"ok":true}` from the public URL
- [ ] `npx wrangler deploy` and `npx wrangler pages deploy site` are idempotent — re-running them does not break the running service

## Files that will be created or modified
- `.github/workflows/deploy.yml` — on push to `main`: tests, `d1 migrations apply --remote`, `wrangler deploy`, `pages deploy site`
- `wrangler.toml` — real resource ids (not secrets)

## Shipping checklist
- [ ] Deployment follows `docs/deploy-setup.md` step by step
- [ ] All required environment variables set on the target platform (not just locally)
- [ ] No secret committed to the repo — secrets injected via the platform's secret manager
- [ ] Health-check endpoint responds correctly after deploy
- [ ] Domain/DNS resolves correctly (if applicable)
- [ ] Rollback procedure from `docs/deploy-setup.md` verified at least once
- [ ] Actual cost matches the budget agreed in `docs/deploy-setup.md`, or the gap is flagged to the author

**5-axis code review:**
- [ ] Correctness: does the deploy config match `docs/deploy-setup.md`?
- [ ] Security: no secrets committed or logged?
- [ ] Readability: is the deploy config self-explanatory to a successor?
- [ ] Performance: no obviously oversized/undersized resource allocation?
- [ ] Surgical: deploy config only, no unrelated application changes?

## Notes for Claude Code
- Stripe webhook endpoint and Email sending must be configured on the live URL before announcing the site.
- `KEY_ENCRYPTION_KEY` is set once and never rotated without a re-encryption migration.
