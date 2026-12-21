# Plug-Anything — Handoff

## Execution order

M0 → M1 → M3 → M5 → UI-1 → M2 → M4 → M9 → M10 → M11 → UI-2 → M7 → M8 → M6 → M12

**CR-8 / CR-9 (spec v4.0, prompts generated 2026-12-21):** M19 → M20 · M21 (independent) · M22 → M23 → M24 → M25. M19–M21 and M22 can start in parallel. M20 and M23 each add a migration: take the next free number when the PR is opened. M17 and M18 stay as before: M17 runs on whatever `REFERENCE_MODELS` holds.

## How to start

1. Clone the repo: `git clone https://github.com/simonediroma/plug-anything`
2. Copy `.dev.vars.example` → `.dev.vars` and fill in the variables (after M0)
3. `npm install && npm run dev` (after M0)
4. Open a Claude Code session in the repo root
5. Write: `what's the next task?`

## Assumptions (to verify)

- Workers Paid plan ($5/mo) is enough for Queues, Vectorize and Workers AI at v1 volumes — check current pricing
- `@modelcontextprotocol/server` 2.5.0 with `ext/skills` runs on Workers — verified in `wrangler dev` (spike M2); conformance suite and CPU under load still to measure in M2
- MCP Registry names `io.github.simonediroma/<name>` until we own a domain namespace
- Embedding model `@cf/baai/bge-base-en-v1.5` (768 dims) is good enough for skill search

## Product decisions not covered by the PRD

3 product decisions not covered by the PRD, all answered on 2026-12-17: `docs/spike-M7.md` (d1 test model: Claude Haiku 5.5 + BYOK choice; d2 cap $20/month) and `docs/spike-M8.md` (d1 Sign in with GitHub). Each is evidence the spec was not fully frozen on that point: the next demolition should look for this kind of gap. PRD write-back pending: §3 Contributions/Success Metrics, §9 User API keys, §10 remove "Global monthly cap".

### CR-8 / CR-9 (2026-12-21)

None. No `kind: DECISION` spike: the owner answered every CR-8/CR-9 question before integration. Owner steps that do not block implementation:
- M19: read NVIDIA's API terms, confirm the two open models, set `NVIDIA_API_KEY` / `OPENROUTER_API_KEY` before the production re-test;
- M21: create the PyPI project and trusted publisher, push `client-v0.1.0`;
- M25: try the company guide once on a separate Cloudflare account.

## Assumptions (CR-8 / CR-9, to verify)

- NVIDIA's API catalog serves the chosen open models through an OpenAI-compatible endpoint, and its trial terms allow a public service's evaluation runs (otherwise OpenRouter, paid).
- Cloudflare Access JWT (`Cf-Access-Jwt-Assertion`, team certs) is available on the company's plan.
- The vendored `server.json` schema 2025-12-11 still fits company MCP servers.

## Notes

- No plugin required — all context is in CLAUDE.md and CLAUDE_MEMORY.md
- CLAUDE_MEMORY.md is tracked by git — this project is worked in Claude Code web/desktop sessions, which clone the repo fresh every time. An unpushed memory update is lost when the session ends: commit the memory update together with the task's changes and push the session branch. The update becomes visible to new sessions once the PR merges.
