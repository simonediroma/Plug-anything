# M27 — Measured scores as attestations

## Context
From CR-11 (`docs/change-requests.md`), written back to `project-spec.md` v4.2.
Depends on M26 and M16 (scores per model). Read first: `worker/src/catalog/scores.ts`, `worker/src/tests/consumer.ts`, `docs/site/extensions.md`.

## Objective
A skill found through ARD carries verifiable evidence of how much it helps, tied by digest to the version measured.

## Out of scope (do not do)
- Safety or quality claims beyond the measured numbers.
- An average across models.

## Acceptance criteria
- [ ] `/attestations/skills/<version hex>.json` is an in-toto Statement v1 with the subject digests and every score of the version (model, tasks, origin, date).
- [ ] The catalog's attestation `digest` and `size` match the bytes served.
- [ ] `io.pluganything/evaluation` is declared in `EXTENSIONS` and documented.
- [ ] With `ARD_SIGNING_KEY` set, manifests are signed (`did-web-v1`, ES256, detached JWS over JCS) and verify with the key in `/.well-known/did.json`. Without it, or with an unusable key, they are unsigned and `did.json` is 404.
- [ ] A new score drops the cached catalog.
- [ ] `search` and `fetch` output is byte-identical to before.
  - Test: `npm test` · Build: `npm run typecheck`

## Data contract
No D1 change. New optional Worker secret `ARD_SIGNING_KEY` (P-256 private JWK).

## Files created or modified
- `worker/src/hub/ard/{trust,identity,jcs}.ts`, `worker/src/catalog/scores.ts`, `worker/src/tests/consumer.ts`
- `scripts/ard-key.ts`, `docs/site/extensions.md`, `docs/deploy-setup.md`

## Implementation — TDD
Write the failing test → implement → refactor.

## Pre-PR Gate
Apply `CLAUDE.md` §8 (5-axis review). Security checklist mandatory: yes.
- [ ] The private key never reaches a response or a log (test).

## Notes for Claude Code
- The key id is the RFC 7638 thumbprint, so a rotated key always gets a new id.
