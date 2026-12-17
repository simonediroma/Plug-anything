# Plug-Anything — Handoff

## Execution order

M0 → M1 → M2 → M3 → M5 → M6 → M7 → M11 → M9 → M2b → M4 → M8 → M10 → M12 → M13 → M14

M7, M9, M10, M13 and M8 need the author's answers in their `docs/spike-M<N>.md` (DECISION) before execution; M2b and M4 need an investigation (INVESTIGATION) before their prompts exist. Run `/cdp:spike-integrate` after each.

## How to start

1. Open a Claude Code web session on the GitHub repo (no local clone needed)
2. After M0: copy `.dev.vars.example` → `.dev.vars` for local runs (`npm install && npx wrangler dev`)
3. Write: `what's the next task?`

## Assumptions (to verify)

- Cloudflare Email Service (Worker binding) is available on the account for magic links — checked in M5 Doubt-Driven Review
- Muse and Dots expose an API usable for automated tests — spike M2b; if not, they get static estimates only
- Cost per component × target test under ~0.05 USD — spike M4
- Capability values in `targets/*.json` start from the prototype's estimates (spec §10)

## Product decisions not covered by the PRD

7 product decisions not covered by the PRD, see `docs/spike-M7.md` (d1 free count, d2 cost cap), `docs/spike-M8.md` (d1 refund), `docs/spike-M9.md` (d1 packs/prices, d2 currency/VAT), `docs/spike-M10.md` (d1 gallery budget), `docs/spike-M13.md` (d1 search mode). Each one is evidence the spec was not actually frozen on that point: the next demolition should look for this kind of gap (pricing and gallery funding — the CFO persona).

## Notes

- No plugin required — all context is in CLAUDE.md and CLAUDE_MEMORY.md
- CLAUDE_MEMORY.md is tracked by git — this project is worked in Claude Code web/desktop sessions, which clone the repo fresh every time. An unpushed memory update is lost when the session ends: commit the memory update together with the task's changes and push the session branch. The update becomes visible to new sessions once the PR merges.
- Cross-macro consistency pass fixed: `users.paid_credits` born in M7 (not M9); `conversions.source_key` added in M7 so M8 can regenerate punch cards; `files` source and `GET /api/targets` added to M7 for M11; `createConversion`/`enqueueTests` named for reuse in M10; `keyMode: project` added in M10; CLI `test` subcommand moved to M4; Muse/Dots/Duet split into M2b; M12 depends on M8.
