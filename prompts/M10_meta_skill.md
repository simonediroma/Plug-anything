# M10 — Meta-skill "create a skill"

## Context
Depends on: M2 complete. Expected state: skills served via SEP-2640; ingest reads `meta-skill/`.

## Existing modules to read first
1. `skills/README.md` (M5) — submission rules, PROVENANCE.json, licenses
2. `docs/brief-onboarding.md` §1 "Third piece" and §4b (MS Learn `microsoft-skill-creator` model)

## Objective
Write the skill that teaches agents to create, test and submit skills to Plug-Anything, and serve it like any other skill.

## Out of scope (do not do)
- New submission tools (submission is a GitHub PR — spec §3)
- Embodied conventions in detail (M11 documents them; link to them)

## Acceptance criteria
- [ ] `meta-skill/create-a-skill/SKILL.md` passes `npm run pipeline` and `skills-ref validate`
- [ ] It covers, each in its own reference file loaded on demand: Agent Skills format + SEP-2640 limits; turning a human how-to into agent steps (local vs. dynamic content); templates per skill type (cognitive procedure, embodied motor skill, discipline such as kung-fu); quality, safety and license rules (own wording, cited sources); submission by PR with PROVENANCE.json and `evals/evals.json`
- [ ] It states that published skills start "unverified" and how "verified" is earned
- [ ] After ingest it is listed by `search` for "create a skill" in the top 3 (test with the local index)
- [ ] Test: `npm test`

## Data contract
No data changes.

## Files that will be created or modified
- `meta-skill/create-a-skill/SKILL.md`
- `meta-skill/create-a-skill/references/format.md`, `from-human-to-agent.md`, `templates.md`, `quality-safety-license.md`, `submit.md`
- `meta-skill/create-a-skill/evals/evals.json`
- `meta-skill/create-a-skill/PROVENANCE.json`
- `worker/test/meta-skill.test.ts`

## Implementation — TDD
Write the failing test → implement → refactor.

## Pre-PR Gate
Apply `CLAUDE.md` §8 (5-axis review). Security checklist mandatory: no.
- [ ] Text only: no scripts, no `allowed-tools`
- [ ] License MIT, written in our own words (no copy from `skill-creator` or `microsoft-skill-creator`)

## Notes for Claude Code
- Progressive disclosure: `SKILL.md` stays short; details live in `references/`.
