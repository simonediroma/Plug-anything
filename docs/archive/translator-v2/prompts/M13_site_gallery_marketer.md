# M13 — Site: gallery and marketer path

## Context
Depends on: M10, M11 complete (M2b for Muse/Dots install steps). Expected state: `/api/gallery`, gallery requests, `targets/*.json` with `install` steps.

## Existing modules to read first
1. `site/components/*` (M11)
2. `worker/api/gallery.js` (M10); `targets/*.json` `install` field (M1, M2b)
3. `project-spec.md` §2 — marketer path, steps 1-6

## Objective
Let a marketer find a tested skill, pick their LLM (ChatGPT, Muse, Dots), see the measured score and limits, download the punch card and follow install steps for that LLM.

## Out of scope (do not do)
- Changing scores or API behaviour; account features (M12)

## Acceptance criteria
- [ ] Gallery page lists entries from `/api/gallery` as `GalleryCard` (repo, description, stars, license, measured plugin score per target); search mode: ⏳ DECISION PENDING (spike-M13-d1) — default free-text — Test: `site/gallery.test.js`
- [ ] Filter by target; only measured scores are shown (no estimates on this page)
- [ ] Choosing an entry + target shows score, confidence, warnings ("what does not work"), download (`origin=gallery`) and the target's `install` steps as a numbered list
- [ ] "Request a repo" form posts to `/api/gallery/requests` and shows the resulting status
- [ ] Test: `npm test`

## Data contract
No data changes.

## Files that will be created or modified
- `site/gallery.html`, `site/gallery.js`
- `site/components/gallery-card.js`, `install-steps.js`, `request-form.js`
- `site/gallery.test.js`

## Pre-PR Gate
Apply `CLAUDE.md` §8 (frontend 5-axis review). Security checklist mandatory: yes — form with user input.
- [ ] Repo descriptions from GitHub rendered as text, links only to `https://github.com/<owner>/<repo>`
- [ ] Origin repo license shown on every card (spec §9)
