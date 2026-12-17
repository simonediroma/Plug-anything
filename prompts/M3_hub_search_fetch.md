# M3 — Hub `search` / `fetch`

## Context
Depends on: M1 complete. Expected state: skills stored in D1/R2 via `ingestSkill`.

## Existing modules to read first
1. `worker/src/catalog/store.ts` — `ingestSkill`, `getSkill`, `getVersionFiles`
2. `worker/src/lib/router.ts` — routing and errors

## Objective
Expose the hub MCP endpoint `/mcp` with two tools in the OpenAI MCP shape: `search` (semantic + filters, verified first, token budget) and `fetch` (full SKILL.md + metadata). Index skills in Vectorize on ingest.

## Out of scope (do not do)
- Serving skills over SEP-2640 or proxying them (M2, M4)
- Registry endpoints (M9); site pages (UI-1)

## Acceptance criteria
- [ ] `search {query, context?:{agentType:"software"|"robot", license?}, maxTokenBudget?}` returns `results[{id,title,url,text}]` where `text` carries skill uri, server url, status and score if any; `agentType:"robot"` returns only `has_embodied=1` skills (test)
- [ ] Ranking: every verified result precedes every unverified one; within a group by similarity (test with fixtures)
- [ ] Response size ≤ `maxTokenBudget` (default 2000, chars/4 estimate) — results are dropped, never truncated mid-entry, and a warning is returned (test)
- [ ] `fetch {id}` returns the current SKILL.md text + `{license, status, score_*}`; unknown id → JSON-RPC error (test)
- [ ] `/mcp` rate-limited per IP (60 req/min, KV) → `429` (test) · Test: `npm test` · Build: `npm run typecheck`

## Data contract
No D1 changes. Vectorize index `skills-index` (768 dims, cosine): vector id = `skills.id`; metadata `{status, hasEmbodied, license}` — mirrors M1 columns.

## Files that will be created or modified
- `worker/src/hub/mcp.ts` — `/mcp` MCP server (Streamable HTTP) with `search`, `fetch`
- `worker/src/hub/search.ts` — embedding, Vectorize query, filters, ranking, budget
- `worker/src/catalog/store.ts` — `ingestSkill` also upserts the embedding (name + description + first 2000 chars)
- `worker/src/lib/ratelimit.ts`
- `wrangler.toml` — bindings `VECTORIZE`, `AI`, `CACHE`
- `worker/test/search.test.ts`

## API Contract
- MCP `POST /mcp` — public — tools `search`, `fetch` as above; tool errors as JSON-RPC errors; HTTP `429` when rate-limited.

## Implementation — TDD
Write the failing test → implement → refactor.

## Pre-PR Gate
Apply `CLAUDE.md` §8. Security checklist mandatory: yes — public endpoint, user input.
- [ ] Query length capped (≤ 500 chars) before embedding
- [ ] Skill text returned as data; no field interpreted

## Notes for Claude Code
- Embeddings: Workers AI `@cf/baai/bge-base-en-v1.5` (768 dims) — matches `docs/deploy-setup.md`.
- Use the same MCP server package M2 settles on; if M2 is not merged yet, use `@modelcontextprotocol/server` v2 directly — the hub does not need the skills extension.
