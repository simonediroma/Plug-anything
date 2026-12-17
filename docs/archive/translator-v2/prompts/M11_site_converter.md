# M11 — Site: converter, matrix, cost, download

## Context
Depends on: M7 complete. Expected state: `/api/convert`, `/api/targets`, download endpoint.

## Existing modules to read first
1. `prototype/index.html` — layout, folder upload (File API), matrix rendering
2. `worker/api/convert.js`, `worker/api/targets.js` (M7) — response shapes

## Objective
Build the public converter page: pick a source (GitHub repo, paste, folder upload), pick targets, see the static preview (clearly labelled as estimate) and the test cost, download the punch cards.

## Out of scope (do not do)
- Login, keys, credits, test buttons (M12); gallery (M13)

## Acceptance criteria
- [ ] The three source modes call `POST /api/convert` with the right payload; folder upload skips binaries and files over 2 MB total with a visible message — Test: `site/app.test.js` (jsdom, fetch mocked)
- [ ] `ScoreMatrix` renders components × targets with `ScoreBadge`; every estimate shows the label "Estimate — not tested" — Test: `site/components/score-matrix.test.js`
- [ ] Native environments from `/api/targets` are shown as "Reads skills natively — no conversion needed" and are not selectable in `TargetPicker`
- [ ] `CostEstimate` shows the USD estimate per target; download buttons hit `/download?target=&origin=site`
- [ ] Test: `npm test`

## Data contract
No data changes.

## Files that will be created or modified
- `site/index.html`, `site/app.js`, `site/api.js` (fetch wrapper, error shape)
- `site/styles.css` — design tokens as CSS variables, light/dark
- `site/components/button.js`, `input.js`, `target-picker.js`, `score-badge.js`, `score-matrix.js`, `cost-estimate.js`
- `site/app.test.js`, `site/components/score-matrix.test.js`
- `vitest.config.js` — jsdom environment for `site/**`; devDep `jsdom`

## Pre-PR Gate
Apply `CLAUDE.md` §8 (frontend 5-axis review). Security checklist mandatory: yes — forms with user input.
- [ ] Skill text and repo names rendered with `textContent`, never `innerHTML`
- [ ] Every control reachable by keyboard; ScoreBadge color is not the only signal (number + confidence word)

## Notes for Claude Code
- Components are plain ES modules exporting `render(props) → HTMLElement`; PascalCase names in docs, kebab-case files.
- English UI copy, concise, limits always stated (spec §6).
