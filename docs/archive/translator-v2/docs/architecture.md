# Plug-Anything — Architecture and Technical References

## Project

**Plug-Anything** — *Plug any skill into any LLM.* Analyzer + converter that takes a Claude skill or plugin and makes it usable on LLMs that do not read skills natively, with a measured test score.

**Objective:** for creators of Claude skills/plugins (primary) and marketers using other AI tools (secondary): convert a skill/plugin into a "punch card" for ChatGPT, Muse, Dots, open-weight models and generic APIs, test it automatically, and show how well it really works. Source of truth: `project-spec.md` v2.0 (frozen).

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | HTML + vanilla JavaScript (ES modules), no framework, on Cloudflare Pages (`site/`) |
| Backend | Cloudflare Workers (JavaScript, `worker/`), Queues for test jobs, Cron Trigger for the gallery crawler |
| Database | Cloudflare D1 (SQLite) — users, magic links, API keys, conversions, downloads, test runs, payments, gallery |
| Storage | R2 (`ARTIFACTS` bucket: punch card zips, test reports), KV (`CACHE`: rate limits, GitHub cache) |
| Auth | Magic link by email sent from the Worker; session = HMAC-signed cookie `pa_session` |
| Payments | Stripe Checkout + webhook, called with `fetch` (no SDK) |
| LLM for tests | OpenAI, Meta, OpenRouter (open-weight) APIs; user keys encrypted in D1 |
| CLI | Python 3.10+, standard library only (`cli/pluganything.py`) |
| Deploy | Wrangler + GitHub Actions |

---

## Architecture

Monorepo. One shared engine (`core/`, pure JS, no I/O) used by the Worker and the site; a Python port in `cli/` kept identical by a parity test. Target definitions are JSON in `targets/`, read by both JS and Python. The Worker exposes `/api/*` on the same domain as the Pages site.

### Repository Structure

```
plug-anything/
├── core/            # parse, convert, analyze (static estimate, plugin score, cost), zip
├── targets/         # <id>.json per non-native target + native.json
├── fixtures/        # sample plugins shared by JS and Python tests
├── cli/             # pluganything.py + tests/ (pytest)
├── worker/
│   ├── index.js     # entry: fetch (router), queue, scheduled
│   ├── lib/         # router, errors, session, crypto, github, ratelimit, email
│   ├── api/         # auth, keys, convert, quota, billing, tests, gallery handlers
│   ├── tests/       # queue consumer for test runs
│   └── gallery/     # crawler
├── site/            # index.html, app.js, styles.css, components/*.js
├── migrations/      # D1 SQL migrations, one per macro that needs it
├── tests/parity/    # JS vs Python output comparison
├── prototype/       # exploratory v1 (reference only)
├── wrangler.toml
└── package.json
```

---

## Environment Variables

| Variable | Description | Example |
|----------|-------------|---------|
| `APP_URL` | Public site URL | `https://plug-anything.pages.dev` |
| `SESSION_SECRET` | HMAC key for session cookies (secret) | 64 hex chars |
| `KEY_ENCRYPTION_KEY` | AES-256 key for user API keys, base64 (secret) | 44 chars base64 |
| `EMAIL_FROM` | Sender of magic links | `login@plug-anything.dev` |
| `FREE_TESTED_CONVERSIONS` | Free tested conversions per account | `⏳ DECISION (spike-M7-d1)` |
| `FREE_COST_CAP_USD` | Max estimated cost for a free test | `⏳ DECISION (spike-M7-d2)` |
| `OPENAI_API_KEY`, `META_API_KEY`, `OPENROUTER_API_KEY` | Project keys for free tests and gallery (secrets) | — |
| `GITHUB_TOKEN` | GitHub read token for loader and crawler (secret) | — |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe (secrets) | — |

Local: `.dev.vars` (gitignored), template in `.dev.vars.example`.

---

## I/O Schema — Main Flows

**Convert (preview):**
```
POST /api/convert {source:{type:github|paste|files,...}, targets:[id]}
→ core.parse → core.convert per target → core.analyze (estimate) + estimateCost
→ {conversionId, components[], scores[kind=estimate], cost{usd}, warnings[]}
```

**Test (measured):**
```
POST /api/conversions/:id/test {targets, keyMode:own|free}
→ consume credit → Queue msg per component×target → runTest (core/testing)
→ test_runs rows + R2 report → measured scores + pluginScore
```

**Gallery:**
```
Cron weekly / POST /api/gallery/requests {repo} → createConversion → enqueueTests
→ gallery_entries (only with measured scores) → GET /api/gallery
```

---

## Commands

```bash
npx wrangler dev                      # Worker locally (with local D1/R2/KV)
npx wrangler pages dev site           # site locally
npm test                              # Vitest (core, worker, site)
npm run test:parity                   # JS vs Python output
python -m pytest cli/tests            # CLI tests
npx wrangler d1 migrations apply DB   # apply migrations (--local / --remote)
npx wrangler deploy                   # deploy Worker
npx wrangler pages deploy site        # deploy site
```

---

## Operational Notes

- Score rounding: `Math.floor(x + 0.5)` in JS, `int(x + 0.5)` in Python (Python's `round` is banker's rounding).
- Plugin score = 70% mean of components + 30% weakest component.
- Confidence: high ≥ 85, medium 60-84, low < 60.
- GitHub API: authenticated from the Worker only (`GITHUB_TOKEN`); the browser never calls GitHub directly.
- Waiting on LLM APIs does not count as Worker CPU time; long runs go through Queues anyway.
