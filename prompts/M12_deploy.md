# M12 — Deploy Setup

## Context
Depends on: M0-M11 and UI-1/UI-2 complete (application builds and runs locally). Expected state: `docs/deploy-setup.md` exists with the confirmed deploy decision.

## Objective
Provision the deploy target described in `docs/deploy-setup.md` and get the current build reachable at a public URL, deployed by GitHub Actions on merge to `main`.

## Acceptance criteria
- [ ] Deploy completes following `docs/deploy-setup.md` step by step
- [ ] `GET <APP_URL>/health` returns `{"ok":true}`; `/mcp` answers an MCP `initialize`
- [ ] `.github/workflows/deploy.yml` runs migrations then `wrangler deploy` on push to `main`; re-running it does not break the service

## Files that will be created or modified
- `.github/workflows/deploy.yml`
- `wrangler.toml` — production resource ids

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
- Ingest workflow (M5) must run after deploy on the same push: order the jobs (`needs:`).
