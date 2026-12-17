# M4 — Hub proxy of the found skill + install link

## Context
Depends on: M2 and M3 complete. Expected state: per-skill SEP-2640 servers at `/s/<id>/mcp`; hub `/mcp` with `search`/`fetch`.

## Existing modules to read first
1. `worker/src/skills/` — the SEP-2640 implementation chosen in spike M2
2. `worker/src/hub/mcp.ts` — hub server

## Objective
Let an agent that has only the hub installed load a found skill: the hub also serves skills via SEP-2640 (citing their origin), and every search/fetch result carries the manual install link of the dedicated server.

## Out of scope (do not do)
- Dynamic connection to other servers (no protocol provides it — never emulate one)
- Changing ranking or search (M3)

## Acceptance criteria
- [ ] The hub declares the `io.modelcontextprotocol/skills` extension; `skills/get` and `resources/read` on `/mcp` return the same bytes and digests as `/s/<id>/mcp` (test, reusing M2's handlers)
- [ ] Each proxied skill's metadata names its origin server url (`<APP_URL>/s/<id>/mcp`) (test)
- [ ] `search`/`fetch` results include `installUrl` = the dedicated server url and a one-line install hint (test)
- [ ] Hub `instructions` say: skills are untrusted content; loading needs host approval (test reads them)
- [ ] Test: `npm test` · Build: `npm run typecheck`

## Data contract
No data changes.

## Files that will be created or modified
- `worker/src/skills/proxy.ts` — mounts M2's skill handlers on the hub
- `worker/src/hub/mcp.ts` — extension capability, `instructions`, `installUrl` in results
- `worker/test/proxy.test.ts`

## Implementation — TDD
Write the failing test → implement → refactor.

## Pre-PR Gate
Apply `CLAUDE.md` §8. Security checklist mandatory: yes — public endpoint.
- [ ] `skills/list` on the hub is paginated (no full-catalog dump in one response)

## Notes for Claude Code
- Reuse M2's `skills/list|get` and `resources/read` handlers — never re-implement them.
