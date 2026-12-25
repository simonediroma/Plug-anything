# M28 — ARD search endpoint

## Context
From CR-11 (`docs/change-requests.md`), written back to `project-spec.md` v4.2.
Depends on M26 and M3. Read first: `worker/src/hub/search.ts`, `worker/src/lib/{router,errors}.ts`.

## Objective
Any ARD client or registry can query our catalog with the standard `POST /search`.

## Out of scope (do not do)
- Federation to other registries.
- Facets (`/explore` answers 501) and `GET /agents`.
- Any change to the MCP `search` tool.

## Acceptance criteria
- [ ] `POST /ard/search` accepts `query.text`, `query.filter`, `federation`, `pageSize` (0–100) and `pageToken`; results are ARD entries plus `score` (0–100) and `source`.
- [ ] Ranking and `score` are similarity only: a measured gain never moves a result.
- [ ] Filters: core terms, `publisher`, `$` paths of the ARD profile; anything else is a 400.
- [ ] Errors carry the ARD `errorCode` and `message` next to the project's `error` object, written by the central router.
- [ ] Body capped at 16 KiB, 60 requests a minute per IP.
  - Test: `npm test` · Build: `npm run typecheck`

## Data contract
No D1 change.

## Files created or modified
- `worker/src/hub/ard/{search,filter,routes}.ts`, `worker/src/lib/{router,errors}.ts`

## Implementation — TDD
Write the failing test → implement → refactor.

## Pre-PR Gate
Apply `CLAUDE.md` §8 (5-axis review). Security checklist mandatory: yes.
- [ ] Filter paths are parsed by a fixed grammar; own properties only.

## Notes for Claude Code
- Vectorize returns at most 100 candidates; filters apply to those.
