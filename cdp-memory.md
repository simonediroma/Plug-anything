# Project Memory

## Brand Facts

Facts about the **brand, product or organization** — not about any one campaign. This section **survives a spec
reset**: start a new project for the same brand and `project-spec.md` begins empty, while these rows carry over
and `/cdp:onboarding` reads them instead of asking again.

A fact belongs here only if it passes **both** tests: it doesn't depend on the current campaign, **and** another
campaign on the same brand would need it again. Keep the filter tight — most answers are campaign-bound and
belong in `project-spec.md` alone.

**Nothing is written here without explicit confirmation.** A fact proposed and not confirmed is not a fact.

| Fact | Feeds | Source | Status | Date |
|------|-------|--------|--------|------|
| | | | | |

- **Feeds** — which `project-spec.md` section it fills (§1 Brand Identity, §2 Target Audience, §6 Tone of Voice,
  §8 Competitive Positioning, §9 Constraints are the usual ones; the test decides, not the section number).
- **Source** — `interview`, or the document/path it came from.
- **Status** — `draft` (from an interview, not yet grounded in a durable source) · `current` (grounded in a
  document, or confirmed across more than one project) · `superseded (YYYY-MM-DD)` (a later project contradicted
  it — keep the row, name what replaced it). A fact that changed is more interesting than one that never did.

## Defined Terms

| Term | Definition | Date |
|------|------------|------|
| Punch card | Traduzione di una skill/plugin Claude nel formato nativo di un LLM o tool di destinazione | 2026-12-09 |
| Classe di fedeltà a/b/c | a = si trasferisce pulita come testo; b = perde fedeltà (script, comandi, web, altre skill); c = serve supporto dinamico (dialogo, subagent, MCP). Dalla matrice Osmani del CDP | 2026-12-09 |
| Punteggio di compatibilità | Punteggio 0-100 **misurato** da test automatico di un componente su un target, con confidenza alta/media/bassa; la stima statica è solo anteprima (ridefinito v2.0) | 2026-12-09 |
| Plugin intero | Punteggio del plugin: 70% media dei componenti + 30% componente più debole | 2026-12-09 |

## Architectural Decisions

| Decision | Rationale | Date |
|----------|-----------|------|
| Stack tutto Cloudflare: Pages, Workers JS, D1, R2, KV, Queues/Workflows; Stripe; magic link | L'autore ha già Cloudflare; un solo fornitore | 2026-12-09 |
| Monorepo core JS condiviso + CLI Python con test di parità | Stessa logica in sito e CLI, CLI senza dipendenze | 2026-12-09 |

## Open Promises

| Promise | Context | Date |
|---------|---------|------|
| ~~Aggiungere ai target Muse (Meta), Dots (OpenAI), Duet (Anthropic)~~ — RISOLTA in v2.0 (§3, §10) | Richiesta utente durante il ciclo 1 | 2026-12-09 |

## Session Log

| Date | Completed work | Next step |
|------|----------------|-----------|
| 2026-12-09 | Onboarding: project-spec.md v1.0 (draft unhardened). 9 risposte confermate, metrica = download; 8 limiti dichiarati in §10. Codice esistente = prototipo esplorativo | /cdp:demolish (primo ciclo) |
| 2026-12-09 | Integrate ciclo 1: 6 issue + 1 limite accettato + target Muse/Dots/Duet/open-weight; spec v2.0 hardened | Freeze, poi /cdp:arch-init e /cdp:spec-to-code (opzionale: 2° ciclo con il CFO) |
| 2026-12-09 | Spec v2.0 congelata (frozen) | /cdp:arch-init, poi /cdp:spec-to-code |
| 2026-12-09 | arch-init: architecture-context.md (stack Cloudflare) | /cdp:spec-to-code |
| 2026-12-09 | spec-to-code (Claude Code, GREENFIELD): CLAUDE.md, 13 prompt, 2 spike INVESTIGATION (M2b, M4), 5 file DECISION (7 domande) | Rispondere alle DECISION, investigare M4/M2b, iniziare da M0 |
| 2026-12-14 | Pivot: onboarding nuova spec (hub MCP di skill SEP-2640 per agenti autonomi) → project-spec.md v1.0 draft (unhardened). Spec v2.0 del traduttore, demolition-history e risk-register archiviati in docs/archive/translator-v2/. 9 limiti dichiarati in §10 | /cdp:demolish (primo ciclo) |
| 2026-12-17 | Demolish ciclo 1 (giornalista) su v1.0: 11 issue, 10 risolte + 1 accettata (KPI). Embodied dentro metadata/estensione (2026-12-15). risk-register.md ricreato: 1 accepted, 3 MONITOR | /cdp:integrate |
| 2026-12-17 | Integrated 10 issues from cycle 1 (+1 accepted into §10), spec updated to v2.0 (hardened), translated to English. Rule: all repo files in English | Settle messages (§5) with the author; then freeze or /cdp:demolish cycle 2 |
| 2026-12-17 | Spec v2.1 frozen (author confirmed) | /cdp:arch-init, then /cdp:spec-to-code |
| 2026-12-17 | arch-init: docs/architecture-context.md (single TS Worker: hub + per-skill SEP-2640 servers, D1/Vectorize/R2/KV/Queues, SSR vanilla site, SEO + agent-ready) | /cdp:spec-to-code |
| 2026-12-17 | spec-to-code (Claude Code, GREENFIELD, memory committed, prefix PLUG, no hooks): CLAUDE.md, CLAUDE_MEMORY.md, HANDOFF.md, docs/architecture.md, lessons.md, deploy-setup.md, 13 prompts, 2 INVESTIGATION spikes (M2, M6), 2 DECISION spikes (M7: 2 questions, M8: 1) | Answer DECISIONs M7/M8, investigate M2/M6, start M0 |
| 2026-12-17 | spike-integrate: DECISION spikes M7 (Haiku 5.5 + BYOK model, cap $20) and M8 (Sign in with GitHub) applied to prompts M7, M8, UI-1, UI-2, architecture, memory, handoff. No scope change (anticipated options). PRD write-back pending (§3, §9, §10) | Investigate spikes M2, M6; start M0 |
| 2026-12-17 | Integrate (spike decisions M7, M8 written back to §3, §9, §10): spec v2.2, reopened to hardened | Re-freeze v2.2 (author), then M0 |
| 2026-12-17 | Spec v2.2 re-frozen (author confirmed) | Spikes M2, M6; start M0 |
| 2026-12-17 | INVESTIGATION spikes M2 (official MCP TS SDK `ext/skills` on Workers) and M6 (skill-scanner static+LLM, winnowing, Brave Search) resolved; spike-integrate: prompts M2, M6, CR-1, CR-2 | Write back to spec |
| 2026-12-17 | Integrate (CR-1, CR-2 written back to §9, §10): spec v2.3, re-frozen (author asked to integrate and merge) | Start M0 |
| 2026-12-18 | /cdp:integrate CR-3: spec v2.4 — §9 contributor keys bound to the GitHub account id, §10 Scan recall measured (20/20, 0 false positives). Re-frozen | Monitor R2–R4; next CR via /cdp:integrate |
| 2026-12-18 | /cdp:integrate CR-4: spec v2.5 — §3 curated import (GitHub App), §9 import constraints, §10 initial catalog + upstream sync out of v1. Re-frozen | Implement M13 (`prompts/M13_curated_import.md`) |
| 2026-12-18 | /cdp:integrate CR-5: spec v2.6 — §3 measured test sees SKILL.md + linked references/ (≤ 64 KiB) and a separate behaviour score for embodied skills (simulated tools, scripted world), §9 scenarios via `io.pluganything/scenario`, §10 Embodied testing (no physics/robots, no bridge). Re-frozen | Generate the macro prompt for CR-5 (M7 follow-up), then implement |
| 2026-12-19 | /cdp:integrate CR-7: spec v3.0 (major) — loader of proven skills: §3 scores per model (three-model reference set), search by caller's model, host-format exports, import and verification as separate batches, stop criterion; §1/§4/§5 positioning, §8 competitors, §9 constraints, §10 limitations. Reopened to hardened, not re-frozen | Integrate CR-6 (benchmarks, PR #50) on top, then re-freeze; generate macro prompts |
| 2026-12-19 | /cdp:integrate CR-6: spec v3.1 — §3 benchmark suites (5 runs × 10 items per model, interval, pass^5, reused baseline, per-suite ranking) + fourth task origin, §8 differentiator, §9 suite constraints, §10 Independent tasks + new limitation Benchmark suites. Frozen | Generate macro prompts (CR-7 exports, tests v3 with suites, search by model, import without auto-test) |
| 2026-12-21 | /cdp:integrate CR-8: spec v3.2 — public reference set = two open-weight models (NVIDIA, OpenRouter fallback), commercial models only on contributor keys / company instances / local client; BYOK + Google, NVIDIA; local Python test client (results local). Then CR-9: spec v4.0 (major) — company instance as v1 goal (new primary audience, self-hosted, company MCP servers listed only, SSO + per-agent token, MIT code), stop criterion extended (public hub OR 1 company with 3+ agents). Reopened to hardened, not re-frozen | Freeze if the author asks; generate macro prompts for CR-8 (nvidia provider, Google BYOK, local client) and CR-9 (instance mode, company server listing, deploy guide) |
| 2026-12-21 | Spec v4.0 frozen (author asked; cycle 1 integrated, no ACT NOW open) | Generate macro prompts for CR-8 and CR-9 |
| 2026-12-23 | Spec reopened by the author; CR-11 integrated: spec v4.2 — ARD / AI Catalog discovery, measured scores as attestations, ARD search, evaluation of skills hosted elsewhere. Frozen. Macro prompts M26–M29 generated and implemented | Review and merge; owner steps in `docs/deploy-setup.md` |
| 2026-12-25 | /cdp:integrate CR-10: spec v4.1 — open-weight reference set served through OpenRouter (§3, §9), NVIDIA dropped from the set after production timeouts; §10 test cost ≈ $0.01/skill; §11. Reopened to hardened | Freeze if the author asks; config PR (`REFERENCE_MODELS` → openrouter refs) and catalog re-test |
| 2026-12-25 | Spec v4.1 frozen (author asked; cycle 1 integrated, no ACT NOW open) | Config PR for CR-10, catalog re-test |
| 2026-12-29 | CR-12 integrated: spec v4.3 — ARD listing and facets (§7). Frozen. Macro prompt M30 generated and implemented | Review and merge |
