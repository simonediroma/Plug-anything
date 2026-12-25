# M26 — AI Catalog / ARD manifest

## Context
From CR-11 (`docs/change-requests.md`), written back to `project-spec.md` v4.2.
Depends on M9 (skill files under `/.well-known/agent-skills/`, KV cache). Read first: `worker/src/hub/registry/{well-known,cache}.ts`, `worker/src/site/seo.ts`.

## Objective
An ARD finder that reads our domain gets the hub, its search endpoint and every skill as valid ARD entries.

## Out of scope (do not do)
- Editing published skills to add queries: that makes a new version and loses its scores.
- Submitting the hub to any finder (owner).

## Acceptance criteria
- [ ] `/.well-known/ai-catalog.json` and `/.well-known/ard.json` return the same bytes, valid against the vendored ARD schema, as `application/ai-catalog+json` with CORS open.
- [ ] Skill identifier `urn:air:<APP_URL host>:<skill id>:skill`; one entry per skill name; `digest` equals the sha256 of the bytes at `url`.
- [ ] `representativeQueries` come from the measured tasks of the current version (2–5), or are absent.
- [ ] The hub is listed through an MCP Server Card at `/mcp/server-card`.
- [ ] `Agentmap:` in robots.txt, `<link rel="ai-catalog">` in pages, llms.txt and connect.md updated.
  - Test: `npm test` · Build: `npm run typecheck`

## Data contract
No D1 change. Cached in KV like the other registries (1 h, dropped on ingest).

## Files created or modified
- `worker/src/hub/ard/{catalog,entries,identity,jcs,routes}.ts`
- `worker/src/hub/registry/cache.ts`, `worker/src/site/{seo,llms-txt}.ts`, `docs/site/connect.md`
- `worker/test/ard.test.ts`, `worker/test/schemas/ard-entry.schema.json`

## Implementation — TDD
Write the failing test → implement → refactor.

## Pre-PR Gate
Apply `CLAUDE.md` §8 (5-axis review). Security checklist mandatory: yes.
- [ ] The publisher domain comes from `APP_URL`, never from the request.

## Notes for Claude Code
- Run the official `conformance-test manifest <file>` (ards-project/ard-spec) on the real output.
- `specVersion` is `"0.9"` until AI Catalog 1.0.
