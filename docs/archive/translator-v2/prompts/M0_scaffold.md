# M0 — Scaffold Monorepo

## Context
Starting point. The repo holds the CDP files (`project-spec.md`, `architecture-context.md`, `CLAUDE.md`, `CLAUDE_MEMORY.md`, `docs/`, `prompts/`) and an exploratory prototype at the root (`pluganything.py`, `index.html`, `scripts/`, `gallery/`, `.github/workflows/gallery-*.yml`, `.github/ISSUE_TEMPLATE/gallery.yml`, `README.md`, `MANIFESTO.md`).

## Objective
Move the prototype to `prototype/` and create the monorepo structure of `docs/architecture.md`, with a Worker that answers `/api/health`, a placeholder site and CLI, test runners and CI. Must build without errors.

## Out of scope (do not do)
- Any parsing, conversion, auth or DB table (M1+)
- Rewriting README/MANIFESTO content (only move the prototype README to `prototype/README.md` and write a 10-line root README pointing to `project-spec.md`; MANIFESTO.md stays at the root)

## Acceptance criteria
- [ ] Prototype files live under `prototype/` (incl. old workflows as `prototype/github-workflows/*.yml`); `.github/workflows/` contains only `ci.yml`; `.github/ISSUE_TEMPLATE/gallery.yml` moved to `prototype/`
- [ ] `GET /api/health` returns `200 {"ok":true}` — Test: `npm test` (`worker/index.test.js`)
- [ ] `python -m pytest cli/tests` passes (one placeholder test)
- [ ] Build: `npx wrangler deploy --dry-run --outdir dist` succeeds
- [ ] `.dev.vars`, `node_modules/`, `.wrangler/`, `dist/` are gitignored; `.dev.vars.example` lists every variable of `docs/architecture.md`

## Data contract
No data changes.

## Files that will be created or modified
- `prototype/` — moved prototype files
- `package.json` — `type: module`; scripts `test` (vitest run), `test:parity` (placeholder exit 0 until M3), `dev` (wrangler dev); devDeps `vitest`, `wrangler`, `@cloudflare/vitest-pool-workers`
- `vitest.config.js` — workers pool for `worker/**`, node for `core/**`
- `wrangler.toml` — name `plug-anything`, main `worker/index.js`, bindings `DB` (D1), `ARTIFACTS` (R2), `CACHE` (KV), producer/consumer `TESTS` queue `plug-anything-tests`, `[vars]` with `APP_URL`, `EMAIL_FROM`; placeholder ids
- `worker/index.js` — `fetch` handling `/api/health`, 404 JSON otherwise; empty `queue` and `scheduled` exports
- `worker/index.test.js`
- `site/index.html` — placeholder page "Plug-Anything"
- `cli/pluganything.py` — placeholder printing version; `cli/tests/test_placeholder.py`
- `core/.gitkeep`, `targets/.gitkeep`, `fixtures/.gitkeep`, `migrations/.gitkeep`
- `.github/workflows/ci.yml` — on PR: `npm ci && npm test`, `python -m pytest cli/tests`
- `.dev.vars.example`, `.gitignore`, `README.md`

## Pre-PR Gate
Apply `CLAUDE.md` §8 (5-axis review). Security checklist mandatory: no.
- [ ] `git mv` used for the prototype so history is preserved
- [ ] No real ids/secrets in `wrangler.toml`

## Notes for Claude Code
- Keep `CLAUDE.md`, `CLAUDE_MEMORY.md`, `project-spec.md`, CDP files (`cdp-memory.md`, `demolition-history.md`, `risk-register.md`, `project.config.json`) at the root, untouched.
- Python CLI must stay standard-library only; pytest is a dev tool only.
