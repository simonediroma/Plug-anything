# Architecture Context — Plug-Anything

## Tech Stack
| Layer | Technology |
|-------|-----------|
| Frontend | HTML + JavaScript vanilla, nessun framework, su Cloudflare Pages |
| Backend | Cloudflare Workers (JavaScript); Queues/Workflows per i test lunghi sugli LLM |
| Database | Cloudflare D1 (SQLite) per account, quote, conversioni, test, gallery; R2 per punch card e report; KV per cache e rate limit |
| Auth | Magic link via email gestito dal Worker; sessione con cookie firmato |
| Pagamenti | Stripe (Checkout + webhook sul Worker) |
| LLM per i test | API OpenAI, Meta, OpenRouter (open-weight); chiavi utente cifrate in D1, chiave di cifratura nei secret del Worker |
| CLI | Python, sola libreria standard (`pluganything.py`), test con le chiavi dell'utente |
| Deploy | Wrangler + GitHub Actions; crawler gallery come Cron Trigger del Worker |

## Repository Structure
Monorepo. `core/` motore JS condiviso; `cli/` porting Python; `worker/` backend Cloudflare diviso per dominio; `site/` frontend; `targets/` definizioni dei target; `migrations/` schema D1.

## Key Modules
| Module | Path | Responsibility |
|--------|------|----------------|
| Core | `core/` | Parsing di skill/plugin, conversione per target, stima statica (anteprima) |
| CLI | `cli/` | `pluganything.py`: stessa logica del core in Python + test locali |
| API | `worker/api/` | Conversione, account, quote, pagamenti |
| Test runner | `worker/tests/` | Esecuzione sugli LLM via Queues/Workflows, giudice, punteggio misurato |
| Gallery | `worker/gallery/` | Crawler (Cron) e schede della gallery (solo test reali, solo repo pubblici) |
| Site | `site/` | Converter, matrice, gallery, account, pagamento |
| Targets | `targets/` | Un file per LLM di destinazione: formato, capacità, limiti, istruzioni di installazione |

## Conventions
- Testing: Vitest per JS (`*.test.js` accanto al codice); pytest per la CLI in `cli/tests/`; fixture = skill reali (es. repo cdp).
- Parità: un test di confronto verifica che core JS e CLI Python producano lo stesso output.
- Error handling: il Worker risponde sempre `{ error: { code, message } }`, gestione centralizzata nel router; il core restituisce risultati + avvisi senza lanciare eccezioni (nessun taglio silenzioso).
- Naming: file kebab-case; camelCase in JS; snake_case in Python.
- Lingua: codice, UI e README in inglese.

## Design System
- Component library: nessuna; CSS custom con variabili (colori, spaziature, tema chiaro/scuro).
- Key components: Button, Input, TargetPicker, ScoreBadge (0-100 + confidenza), ScoreMatrix (componenti × target), GalleryCard, CostEstimate.
- Naming conventions: PascalCase per i componenti.
- Storybook or docs: n/a.

## What NOT to touch
- Migrazioni D1: solo nuovi file, mai modificate dopo il deploy.
- Pagamenti (Stripe) e cifratura delle chiavi utente: solo con review dedicata.
- Formato di un target: va cambiato insieme in `core/` e `cli/`.
