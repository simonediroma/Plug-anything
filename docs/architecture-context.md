# Architecture Context — Plug-Anything

> Greenfield. Derived from `project-spec.md` v2.1 (frozen). The translator code (v2) is in `docs/archive/translator-v2/`: reference only, never imported.

## Tech Stack
| Layer | Technology |
|-------|-----------|
| Frontend | Vanilla, no framework. Server-side rendered HTML from the same Worker (catalog, skill pages, docs), edge-cached; minimal JS only as progressive enhancement (search box). SEO-compliant (semantic HTML, meta/OG, JSON-LD, sitemap.xml, canonical URLs) and agent-ready (`/llms.txt`, a Markdown version of every page at `<url>.md`, links to the MCP endpoints) |
| Backend | Cloudflare Workers, TypeScript. MCP over Streamable HTTP with `@modelcontextprotocol/server` 2.5.0 + its `ext/skills` subpath (SEP-2640, experimental; spike M2). One Worker: hub (`/mcp`) + per-skill servers (`/s/<skill>/mcp`) routed by path |
| Database | D1 (SQLite): skills, versions, manifests, licenses, provenance, scores, test runs, encrypted contributor keys. Vectorize: semantic index for `search`. R2: skill files (content-addressed by sha256). KV: cache, rate limits |
| Auth | None to use the hub (public, rate-limited). Contributors identified by GitHub account (PR author). Contributor API keys: AES-GCM encrypted in D1, key in a Worker secret |
| Deploy | Wrangler + GitHub Actions. Contribution pipeline = GitHub Actions on PRs (validate → license/plagiarism → injection scan → publish "unverified"); measured tests via Cloudflare Queues |

## Repository Structure
- `worker/` — the single Worker: `src/hub/` (search/fetch, registry API, well-known index), `src/skills/` (SEP-2640 per-skill servers, proxy), `src/lib/` (router, errors, storage, crypto, rate limit), `src/tests/` (queue consumer for measured tests)
- `skills/` — the catalog as files: one folder per skill (`skills/<category>/<name>/SKILL.md`, `references/`, `evals/evals.json`, `PROVENANCE.json`). PRs land here
- `meta-skill/` — the "create a skill" skill (itself served via SEP-2640)
- `pipeline/` — CI scripts: format/SEP-limit validation, license check, plagiarism check, injection scan, manifest + sha256 build
- `worker/src/site/` — SSR templates (plain TS template functions, no framework) for catalog, skill pages and docs, incl. how to use our declared extensions; `site/assets/` — CSS and the small JS for progressive enhancement
- `migrations/` — D1 SQL migrations
- `docs/` — spec-adjacent docs, spikes; `docs/archive/` frozen history

## Key Modules
| Module | Path | Responsibility |
|--------|------|----------------|
| Hub MCP | worker/src/hub/ | `search` + `fetch` (OpenAI MCP shape), context filters, token budget, ranking (verified first) |
| Skill servers | worker/src/skills/ | SEP-2640 `skills/list`, `skills/get`, `resources/read`, manifest with digests; hub proxy of the found skill |
| Registry & discovery | worker/src/hub/registry/ | MCP Registry OpenAPI (sub-registry), `server.json` generation, `/.well-known/agent-skills/index.json` |
| ARD | worker/src/hub/ard/ | AI Catalog / ARD manifest, evaluation attestations, `POST /ard/search` (CR-11), `GET /ard/agents` and `POST /ard/explore` (CR-12) |
| External evaluations | worker/src/external/ + pipeline/external/ | Finds, pins and measures skills hosted elsewhere; never stores their text (CR-11) |
| Contribution pipeline | pipeline/ + .github/workflows/ | Checks on each PR, publication as "unverified" |
| Measured tests | worker/src/tests/ | M4 method (with/without skill, 3 tasks, assertions, judge); BYOK or our keys up to the global monthly cap |
| Meta-skill | meta-skill/ | Teaches agents to write, test and submit skills (cognitive + embodied) |

## Conventions
- Language: TypeScript strict; code, UI, README, docs and spec in English
- Testing: Vitest (+ `@cloudflare/vitest-pool-workers`), tests next to code as `*.test.ts`; SEP-2640 conformance tests + MCP Inspector as acceptance
- Error handling: MCP errors via JSON-RPC error codes; HTTP routes answer `{ "error": { "code", "message" } }` from the central router only; expected conditions return results + warnings, no throws
- Naming: files kebab-case, functions/variables camelCase, types PascalCase; skill names = Agent Skills `name` (lowercase, hyphens)
- No new protocols: only existing standards; anything beyond is a declared extension under `io.pluganything/*` and documented in the site/hub
- Secrets never logged; user keys never returned in clear
- Atomic commits; no code without a macro prompt (CDP)

## Design System
- Component library: none (vanilla HTML/CSS, server-rendered, minimal JS, accessible)
- Key components: catalog list, skill page (score, license, provenance, install link), search box
- Naming conventions: <not determined>
- Storybook or docs: n/a

## What NOT to touch
- `project-spec.md` (frozen — changes only via /cdp:integrate)
- `docs/archive/` (history, read-only)
- Published skill versions: immutable once published (new version = new digest); never rewrite in place
- Merged D1 migrations: add new ones only
- Encryption of contributor keys: changes only with dedicated review
