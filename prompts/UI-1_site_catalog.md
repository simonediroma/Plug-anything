# UI-1 — SSR site: catalog and skill pages

## Context
Depends on: M3 and M5 complete. Expected state: catalog in D1 with provenance columns (M5), search in Vectorize (M3).

## Existing modules to read first
1. `worker/src/lib/router.ts`
2. `worker/src/hub/search.ts` — reuse for the site search
3. `worker/src/catalog/store.ts`

## Objective
Server-render the public catalog and a page per skill, vanilla HTML from the Worker, SEO-compliant, minimal JS.

## Out of scope (do not do)
- Docs pages, `llms.txt`, `.md` versions (UI-2)
- Any client framework or bundler

## Acceptance criteria
- [ ] `GET /` lists skills (verified first) with search via `GET /?q=` working without JS (test on HTML)
- [ ] `GET /skills/<id>` shows name, description, status, score with model and tasks (only if measured), license with attribution, provenance, MCP server url and install hint (test)
- [ ] Every page has title, meta description, canonical, OG tags and JSON-LD (`SoftwareSourceCode`); `GET /sitemap.xml` and `/robots.txt` exist (test)
- [ ] All skill-derived text is HTML-escaped (test with a `<script>` in a description)
- [ ] Test: `npm test` · Build: `npm run typecheck`

## Data contract
No data changes.

## Files that will be created or modified
- `worker/src/site/html.ts` — `html` tagged template with escaping
- `worker/src/site/layout.ts`, `catalog.ts`, `skill-page.ts`, `seo.ts`
- `site/assets/styles.css`, `site/assets/search.js` (progressive enhancement only)
- `wrangler.toml` — static assets binding for `site/assets`
- `worker/test/site.test.ts`

## Implementation — TDD
Write the failing test → implement → refactor.

## Pre-PR Gate
Apply `CLAUDE.md` §8 — frontend 5-axis review (Accessibility instead of Security). Security checklist mandatory: yes — `q` is user input.
- [ ] Works with JS disabled; JS < 5 KB
- [ ] Pages cached at the edge and purged on ingest

## Notes for Claude Code
- The score label names the model id from `skills.score_model` (spike-M7-d1).
- Unverified skills show the "scanned, not guaranteed" label (spec §3).
