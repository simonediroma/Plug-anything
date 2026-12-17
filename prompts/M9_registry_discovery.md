# M9 — Registry and discovery

## Context
Depends on: M2 complete. Expected state: per-skill SEP-2640 servers at `/s/<id>/mcp`.

## Existing modules to read first
1. `worker/src/catalog/store.ts`
2. `worker/src/skills/` (M2)

## Objective
Make every skill discoverable with existing standards: a `server.json` per skill, a read-only MCP Registry API (sub-registry) over our catalog, and `/.well-known/agent-skills/index.json` for installers.

## Out of scope (do not do)
- Publishing to the official MCP Registry with `mcp-publisher` (manual step, documented in UI-2)
- Indexing third-party servers (undecided, spec §10)

## Acceptance criteria
- [ ] `GET /s/<id>/server.json` validates against the official `server.json` schema (test with the schema vendored in `worker/test/schemas/`); name `io.github.simonediroma/<name>`, remote = `<APP_URL>/s/<id>/mcp`
- [ ] `GET /v0/servers` and `GET /v0/servers/{name}` follow the MCP Registry OpenAPI (list with cursor pagination) (test)
- [ ] `GET /.well-known/agent-skills/index.json` follows the Agent Skills Discovery RFC, with each skill's sha256 digest from `skill_versions` (test)
- [ ] All three are cached in KV and invalidated by `ingestSkill` (test)
- [ ] Test: `npm test` · Build: `npm run typecheck`

## Data contract
No data changes.

## Files that will be created or modified
- `worker/src/hub/registry/server-json.ts`, `registry-api.ts`, `well-known.ts`
- `worker/src/catalog/store.ts` — cache invalidation hook
- `worker/test/registry.test.ts`, `worker/test/schemas/server.schema.json`

## API Contract
- `GET /s/:id/server.json`, `GET /v0/servers?cursor&limit`, `GET /v0/servers/:name`, `GET /.well-known/agent-skills/index.json` — public — `200`; `404` unknown; `400` bad cursor/limit (limit 1-100).

## Implementation — TDD
Write the failing test → implement → refactor.

## Pre-PR Gate
Apply `CLAUDE.md` §8. Security checklist mandatory: yes — public endpoints (reuse `lib/ratelimit.ts` from M3).

## Notes for Claude Code
- Vendor the exact schema/OpenAPI versions used and note them in `docs/architecture.md` Operational Notes.
