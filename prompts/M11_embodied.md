# M11 — Embodied layer: conventions + 2 demo skills

## Context
Depends on: M2 complete. Expected state: skills served via SEP-2640; `has_embodied` set on ingest (M1).

## Existing modules to read first
1. `project-spec.md` §3 "Two layers per skill" and §9 "Embodied inside existing standards"
2. `docs/brief-onboarding.md` §5 and §5b (egg and kung-fu examples)

## Objective
Implement the embodied convention inside existing standards and publish two text-only demo skills (fry an egg, kung-fu basics) written as a dynamic physical model, not fixed values.

## Out of scope (do not do)
- Robot execution or simulator tests (outside v1)
- Any field outside `metadata` and the `io.pluganything/embodied` extension

## Acceptance criteria
- [ ] Ingest reads `metadata` keys `io.pluganything/embodiment`, `io.pluganything/sensors`, `io.pluganything/actuators` (comma-separated strings, per Agent Skills `metadata` string map) and exposes them in `skills/list` entries under `_meta["io.pluganything/embodied"]` (test)
- [ ] `skills/cooking/fry-an-egg/` and `skills/martial-arts/kung-fu/` each have `SKILL.md` (cognitive) + `references/embodied.md` with: goal and observable end state, physical principles, how to calibrate, error and stop signals, safety constraints; real values only as examples with conditions and source
- [ ] Both carry a safety disclaimer ("knowledge, not robot control") and `status` stays `unverified` until a human review is recorded in `PROVENANCE.json` (`reviewedBy`) — pipeline check (test)
- [ ] `docs/extensions/embodied.md` documents the extension as a declared proposal
- [ ] Test: `npm test`

## Data contract
| Entity.field | Type | Required | Constraints / validation | Introduced in |
|---|---|---|---|---|
| `PROVENANCE.json.reviewedBy` | `string?` | for embodied skills | GitHub login of the human reviewer | this macro |
| frontmatter `metadata["io.pluganything/embodiment"]` etc. | `string` | for embodied skills | comma-separated values | this macro |

## Files that will be created or modified
- `worker/src/catalog/frontmatter.ts` — read embodied metadata
- `worker/src/skills/` — `_meta` on list entries (use the list-entry hook M2 settles on; if M2 has none, add it there, in M2's module)
- `pipeline/checks.ts` — embodied skills need `reviewedBy` and the disclaimer
- `skills/cooking/fry-an-egg/**`, `skills/martial-arts/kung-fu/**`
- `docs/extensions/embodied.md`
- `worker/test/embodied.test.ts`

## Implementation — TDD
Write the failing test → implement → refactor.

## Pre-PR Gate
Apply `CLAUDE.md` §8. Security checklist mandatory: no (no new endpoint; skill files go through M5's pipeline).
- [ ] No prescriptive fixed values (no "grip at 5 N"); every number is an example with conditions and source

## Notes for Claude Code
- Content is a demo: "demos today, executable by robots soon" (spec §5) — never claim execution.
