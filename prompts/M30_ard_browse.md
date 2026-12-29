# M30 — ARD listing and facets

## Context
From CR-12 (`docs/change-requests.md`), written back to `project-spec.md` v4.3.
Depends on M28. Read first: `worker/src/hub/ard/{search,filter,entries}.ts`, `worker/src/hub/registry/cache.ts`.

## Objective
An ARD client can list the whole catalog and count skills by field.

## Out of scope (do not do)
- Entries other than the skills `POST /ard/search` covers.
- Any change to search ranking or to the MCP tools.

## Acceptance criteria
- [ ] `GET /ard/agents`: `filter` (ARD Appendix A), `orderBy`, `pageSize` (1–100, default 20), `pageToken`; answers `items`, `total` and `pageToken` when there is more. The order is total, so pages never overlap.
- [ ] `POST /ard/explore`: up to 10 facets with the filter-key syntax, `limit` and `minCount`; with `query.text` it counts exactly the set the search matches (same cutoff).
- [ ] Bad input is a 400 in the ARD error shape.
- [ ] Explore: body capped at 16 KiB, 60 requests a minute per IP. Listing: only cache misses count.
- [ ] Request text never becomes a cache key.
  - Test: `npm test` · Build: `npm run typecheck`

## Data contract
No D1 change. One KV body per catalog generation (`ard-entries`).

## Files created or modified
- `worker/src/hub/ard/browse.ts` (new), `worker/src/hub/ard/{search,filter,routes}.ts`, `worker/src/lib/errors.ts`

## Implementation — TDD
Write the failing test → implement → refactor.

## Pre-PR Gate
Apply `CLAUDE.md` §8 (5-axis review). Security checklist mandatory: yes.
- [ ] Filter, order and facet fields come from fixed lists or the fixed path grammar.

## Notes for Claude Code
- With `query.text` the matched set is at most 100 skills (Vectorize's maximum), as in the search.
- ARD Appendix A does not define operators: dates accept `=` and `>`, both meaning "after".
