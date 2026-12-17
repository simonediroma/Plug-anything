# UI-2 — Docs pages, `llms.txt` and Markdown versions

## Context
Depends on: UI-1 complete. Expected state: SSR layout, catalog and skill pages.

## Existing modules to read first
1. `worker/src/site/layout.ts`, `html.ts`, `seo.ts`
2. `docs/extensions/embodied.md` (M11, if merged), `skills/README.md` (M5)

## Objective
Add the docs (connect the hub, load skills, declared extensions, contribute) and make every page agent-ready.

## Out of scope (do not do)
- New content in skills; any change to catalog pages beyond adding links

## Acceptance criteria
- [ ] `/docs/connect`, `/docs/extensions`, `/docs/contribute` rendered from Markdown files in `docs/site/` (test)
- [ ] `/docs/extensions` lists every `io.pluganything/*` extension as a declared proposal, with how to use it (test checks the list matches the code's extension ids)
- [ ] `GET /llms.txt` lists the hub endpoint, docs and catalog per the llms.txt format (test)
- [ ] Every HTML page has a Markdown twin at `<url>.md` with the same content (test on `/`, `/skills/<id>`, `/docs/connect`)
- [ ] Test: `npm test` · Build: `npm run typecheck`

## Data contract
No data changes.

## Files that will be created or modified
- `docs/site/connect.md`, `extensions.md`, `contribute.md`
- `worker/src/site/docs.ts`, `llms-txt.ts`, `markdown-twin.ts`
- `worker/test/site-docs.test.ts`

## Implementation — TDD
Write the failing test → implement → refactor.

## Pre-PR Gate
Apply `CLAUDE.md` §8 — frontend 5-axis review. Security checklist mandatory: no (read-only pages, no input).

## Notes for Claude Code
- `/docs/contribute` links to `/contribute/keys` (M8) for contributors who want tests on their own keys.
- `/docs/contribute` explains manual publishing to the official MCP Registry with `mcp-publisher` (M9 out of scope).
