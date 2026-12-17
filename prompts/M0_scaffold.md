# M0 — Scaffold

## Context
Starting point. Repo holds only the spec, CDP files, `docs/` and `docs/archive/` (translator v2, reference only — never import from it).

## Objective
Create the TypeScript Worker skeleton: config, central router with the error format, `/health`, Vitest with the Workers pool. Must typecheck, test and build at completion.

## Out of scope (do not do)
- Any D1 table, R2/Vectorize/Queue binding usage (M1, M3, M7)
- MCP code (M2, M3)
- Anything under `docs/archive/`

## Acceptance criteria
- [ ] `GET /health` → `200 {"ok":true}`; unknown path → `404 {"error":{"code":"not_found","message":"..."}}` (test in `worker/test/router.test.ts`)
- [ ] An exception inside a handler → `500 {"error":{"code":"internal","message":"Internal error"}}`, no stack trace in the body
- [ ] `.dev.vars` and `.wrangler/` in `.gitignore`; `.dev.vars.example` lists the variables of `docs/architecture.md`
- [ ] Test: `npm test`
- [ ] Build: `npm run typecheck && npx wrangler deploy --dry-run`

## Data contract
No data changes.

## Files that will be created or modified
- `package.json` — scripts `dev`, `test`, `typecheck`, `pipeline`; deps pinned exactly
- `tsconfig.json` — strict
- `wrangler.toml` — Worker `plug-anything`, `main = worker/src/index.ts`, compatibility date, `[vars] APP_URL`
- `vitest.config.ts` — `@cloudflare/vitest-pool-workers`
- `worker/src/index.ts` — fetch entry → router
- `worker/src/lib/router.ts` — path router, the only place that formats errors
- `worker/src/lib/errors.ts` — `AppError(code, message, status)` + `errorResponse()`
- `worker/test/router.test.ts`
- `.gitignore`, `.dev.vars.example`
- `README.md` — replace the placeholder with how to run locally (keep it short)

## Implementation — TDD
Write the failing test → implement → refactor.

## Pre-PR Gate
Apply `CLAUDE.md` §8 (5-axis review).
Security checklist (`CLAUDE.md` §8) mandatory: yes — the macro exposes an endpoint.
Checks specific to this macro:
- [ ] Error bodies never contain stack traces or internal messages

## Notes for Claude Code
- Router: a tiny hand-written matcher (method + path pattern), no framework.
- Pin versions exactly; `@modelcontextprotocol/server` and `@olaservo/ext-skills` are NOT added here (M2 decides).
