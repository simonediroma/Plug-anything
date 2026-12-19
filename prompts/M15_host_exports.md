# M15 — Host-format exports (the translator as an output of the hub)

## Context
From CR-7 Part B (`docs/change-requests.md`), written back to `project-spec.md` v3.1 (§3 v1 scope "host-format exports", §9 "Host-format exports", §10 "Host formats drift"; frozen 2026-12-19). Depends on: M1 (stored versions in D1 + R2), M2 (`skillSource`), UI-1/UI-2 (skill page, Markdown twin). Independent of M16–M18. The archived prototype `docs/archive/translator-v2/pluganything.py` (reference only, never imported or edited) wrote the same formats in Python: reuse its knowledge (target paths, size soft limit, link rewriting, AGENTS.md as an index), not its code.

## Existing modules to read first
1. `docs/change-requests.md` → CR-7 (Part B and owner decisions), `project-spec.md` §3, §9, §10
2. `docs/archive/translator-v2/pluganything.py` → `rewrite_links`, `t_cursor`, `t_copilot`, `t_agents_md`, `RULE_SOFT_LIMIT` (read only)
3. `worker/src/skills/source.ts` (`skillSource`: manifest, files by digest), `worker/src/catalog/store.ts` (`getSkill`, `getVersionFiles`, `ID_RE`)
4. `worker/src/site/skill-page.ts`, `markdown-twin.ts`, `routes.ts`; `worker/src/lib/router.ts`, `lib/ratelimit.ts`, `lib/errors.ts`
5. `docs/lessons.md` → "Link rewriting", UI-1/UI-2 entries

## Objective
Every current skill version can be downloaded as a Cursor rule, a Copilot instructions file, an `AGENTS.md` entry or a plain system prompt, generated deterministically at request time from the stored version.

## Out of scope (do not do)
- Any format of our own, or formats beyond the four decided
- An estimated compatibility or fidelity score (the archived translator had one: never bring it back)
- Testing exports (scores are measured on the skill, not on its exported form; §10)
- `search`/`fetch` arguments for the format (M18)
- Storing exports, adding them to the manifest, or changing a version's digest

## Acceptance criteria
- [ ] Pure function `exportSkill(version, format)` in `worker/src/exports/` for `cursor`, `copilot`, `agents-md`, `system-prompt`. Same stored version + format → byte-identical output (test).
- [ ] Each format follows its host's documented shape. Check each against the host's current docs at implementation time and cite the URL in a code comment:
  - Cursor: `.cursor/rules/<name>.mdc` with frontmatter `description`, agent-requested rule;
  - Copilot: `.github/instructions/<name>.instructions.md`;
  - `AGENTS.md`: an index entry that names the skill, says when to use it and links to it;
  - system prompt: plain text.
  One golden-file test per format on a fixture skill.
- [ ] Links to support files (`references/…`) are rewritten to absolute URLs that resolve to the stored file (`/.well-known/agent-skills/<name>/<path>` or the skill's file route). A link to a file not in the manifest is left as text, with a warning (test).
- [ ] Size: a format with a documented limit (Cursor/Copilot soft limit, as in the prototype: 6000 characters) adds a warning when exceeded. Content is never cut silently (test).
- [ ] Route `GET /skills/:id+/export/:format`: `text/plain; charset=utf-8` (or `text/markdown` where the host file is Markdown), `content-disposition: attachment; filename=…`, `x-content-type-options: nosniff`. Warnings go in a header and as a leading comment where the format allows one. Unknown skill or format → central error format, 404/400 (tests).
- [ ] Rate limit on cache misses (KV, same pattern as the site), edge cache keyed by version digest + format (a new version changes the key) (test).
- [ ] Skill page and Markdown twin list the four export links. Export text is never rendered as HTML (test: skill content with `<script>` reaches the download escaped or verbatim as plain text, never in a page).
- [ ] `docs/site/connect.md` (or a new docs page registered in `DOCS`) documents the exports, where each file goes in the host, and the "formats drift" limitation.
- [ ] Test: `npm test` · Build: `npm run typecheck`

## Data contract
No D1 changes: exports are derived text. No new R2 objects.

## Files that will be created or modified
- `worker/src/exports/{index,cursor,copilot,agents-md,system-prompt,links}.ts` (new), `worker/src/exports/routes.ts` (new) + one line in `worker/src/index.ts`
- `worker/src/site/skill-page.ts`, `markdown-twin.ts`
- `docs/site/connect.md` (or a new `docs/site/exports.md` + `DOCS` entry)
- `worker/test/exports.test.ts` + golden fixtures under `worker/test/fixtures/exports/`

## Doubt-Driven Review — run before writing code
Apply `CLAUDE.md` §6 (untrusted skill content leaves the hub in new shapes).
- CLAIM: an export is harmless text. DOUBT: a host loads it as instructions with more trust than a fetched skill (an always-on rule). RECONCILE: keep the hub's untrusted-content note at the top of every export where the format allows a comment, never generate an "always apply" rule, and mark Cursor rules as agent-requested.
- CLAIM: link rewriting is safe. DOUBT: a crafted link (`../`, `javascript:`, absolute URL to another host) becomes a live link in the host. RECONCILE: rewrite only relative paths that resolve inside the stored manifest, leave anything else as plain text, and test hostile links.
- CLAIM: four formats are stable. DOUBT: hosts change formats (§10). RECONCILE: one file per format with its source URL and check date, golden tests, no shared assumptions between formats.

## Pre-PR Gate
Apply `CLAUDE.md` §8. Security checklist mandatory: yes. The macro adds a public endpoint (rate limit) and ships untrusted content in new shapes. Frontend: 5-axis review with Accessibility for the export links.

## Notes for Claude Code
- TDD on `exportSkill` and the link rewriter: pure functions with many branches.
- Read files only through the stored manifest and digests (lessons M2); a request path never becomes an R2 key.
