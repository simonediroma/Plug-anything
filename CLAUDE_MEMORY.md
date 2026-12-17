# Plug-Anything — Session Memory

> Tracked file — commit and push it after each completed task (sessions run on fresh clones; unpushed updates are lost). Updated by Claude Code after each completed task (Rule 2 in CLAUDE.md). Do not modify manually unless necessary.

---

## Macro Status

- [ ] M0 — Scaffold: Worker TS, router, errors, Vitest, `/health` — `prompts/M0_scaffold.md`
- [ ] M1 — Catalog ingest: skill folders → D1 + R2, manifest — `prompts/M1_catalog_ingest.md`
- ⏳ M2 — SEP-2640 server per skill — SPIKE PENDING — `docs/spike-M2.md` (no prompt file yet)
- [ ] M3 — Hub `search` / `fetch` — `prompts/M3_hub_search_fetch.md`
- [ ] M4 — Hub proxy of the found skill + install link (needs M2) — `prompts/M4_hub_proxy.md`
- [ ] M5 — PR pipeline: format, limits, license, provenance → "unverified" — `prompts/M5_pr_pipeline.md`
- ⏳ M6 — Plagiarism check + injection/script scan — SPIKE PENDING — `docs/spike-M6.md` (no prompt file yet)
- ⏳ M7 — Measured tests → "verified" — DECISION PENDING — `docs/spike-M7.md` — `prompts/M7_measured_tests.md`
- ⏳ M8 — Contributor BYOK keys — DECISION PENDING — `docs/spike-M8.md` — `prompts/M8_contributor_keys.md`
- [ ] M9 — Registry and discovery (needs M2) — `prompts/M9_registry_discovery.md`
- [ ] M10 — Meta-skill "create a skill" (needs M2) — `prompts/M10_meta_skill.md`
- [ ] M11 — Embodied layer: conventions + 2 demo skills (needs M2) — `prompts/M11_embodied.md`
- [ ] UI-1 — SSR site: catalog and skill pages — `prompts/UI-1_site_catalog.md`
- [ ] UI-2 — Docs pages, `llms.txt`, Markdown versions — `prompts/UI-2_site_docs_agent_ready.md`
- [ ] M12 — Deploy — `prompts/M12_deploy.md`

---

## Current Session

**Last session:** —
**Branch:** —
**Current PR:** —

**Next session — start here:**
Start from M0 (`prompts/M0_scaffold.md`) on branch `claude/plug-m0-scaffold`. In parallel, resolve spike M2 (`docs/spike-M2.md`: can `@olaservo/ext-skills` run in a Worker?) — it blocks M4, M9, M10, M11. Order: M0 → M1 → M3 → M5 → UI-1 → (M2 after spike) → M4 → M9 → M10 → M11 → UI-2 → (M6, M7, M8 after spikes) → M12.

---

## Decisions made

- Mode: **GREENFIELD** on simonediroma/plug-anything; translator v2 archived in `docs/archive/translator-v2/` (reference only)
- Single Cloudflare Worker in TypeScript: hub `/mcp`, per-skill `/s/<id>/mcp`, site, admin — D1, Vectorize, R2 (sha256), KV, Queues
- Catalog lives as files in `skills/` (+ `meta-skill/`); ingest on merge via `POST /admin/ingest`
- No new protocols; extensions only under `io.pluganything/*`, declared and documented
- Site: vanilla SSR from the Worker, SEO + agent-ready (`llms.txt`, `.md` twins)
- Ticket prefix `PLUG`, branches `claude/plug-m<N>-<slug>`; memory committed; no git hooks

---

## Blockers

- Spike M2 (SEP-2640 on Workers) blocks M4, M9, M10, M11
- Spike M6 (plagiarism/injection tools) blocks M6
- DECISION M7 (models, monthly cap) and M8 (how contributors submit keys) wait for the author

---

## Operational notes

- Spec is frozen (`project-spec.md` v2.1): product changes go through `/cdp:integrate`; DECISION answers must be written back to the spec section named in each spike
- Resolve spikes with `/cdp:spike-integrate`
- `@olaservo/ext-skills` is experimental: pin exact versions
