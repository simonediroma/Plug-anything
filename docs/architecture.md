# Plug-Anything — Architecture and Technical References

## Project

**Plug-Anything** — an MCP hub of agent skills: find them, load them over SEP-2640, see measured scores, and let agents write new ones.

**Objective:** for agent builders (primary, v1) and skill creators, human or agent (secondary): a remote MCP hub that searches skills (`search`/`fetch`), serves each skill through its own SEP-2640 server, measures how much a skill helps (with/without, declared model and tasks), and teaches agents to create and submit skills. Source of truth: `project-spec.md` v2.3 (frozen). Detailed context: `docs/architecture-context.md`.

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Vanilla, server-side rendered HTML from the same Worker (TS template functions), edge-cached; minimal JS as progressive enhancement. SEO (semantic HTML, meta/OG, JSON-LD, sitemap) + agent-ready (`/llms.txt`, `<url>.md`) |
| Backend | Cloudflare Worker, TypeScript strict. MCP over Streamable HTTP: `@modelcontextprotocol/server` 2.5.0 with its `ext/skills` subpath (SEP-2640, experimental; spike M2) |
| Database | D1 (SQLite) via plain SQL + typed helpers; Vectorize (semantic index); R2 `SKILL_FILES` (content-addressed by sha256); KV `CACHE` (cache, rate limits); Queues `TEST_JOBS` (measured tests) |
| Deploy | Wrangler + GitHub Actions (PR pipeline, deploy on merge to `main`) |
| Auth | None to use the hub. Admin ingest: bearer `INGEST_TOKEN`. Contributors: GitHub account (PR author); key management via Sign in with GitHub (M8) |

---

## Architecture

Single Worker, routed by path; the catalog of skills lives as files in the repo (`skills/`) and is ingested into D1/R2/Vectorize on merge.

### Repository Structure

```
plug-anything/
├── worker/
│   ├── src/
│   │   ├── index.ts         # fetch (Access gate in company mode, then router), queue
│   │   ├── routes.ts        # the route table (every module's routes)
│   │   ├── lib/             # router, errors, sql, storage, crypto, ratelimit, access (M22 Access JWT gate)
│   │   ├── catalog/         # ingest, manifest, skill store (M1)
│   │   ├── skills/          # SEP-2640 per-skill servers (M2), proxy (M4)
│   │   ├── hub/             # search/fetch (M3), registry + well-known (M9), ard/ (AI Catalog, attestations, ARD search, listing and facets; M26–M28, M30)
│   │   ├── external/        # evaluations of skills hosted elsewhere (M29)
│   │   ├── tests/           # measured tests: queue consumer (M7)
│   │   ├── keys/            # contributor BYOK keys (M8)
│   │   └── site/            # SSR pages (UI-1, UI-2)
│   └── test/                # Vitest (workers pool)
├── skills/                  # catalog: skills/<category>/<name>/{SKILL.md, references/, evals/, PROVENANCE.json}
├── meta-skill/              # "create a skill" skill (M10)
├── pipeline/                # CI checks run on PRs (M5, M6)
├── site/assets/             # CSS + small JS
├── migrations/              # D1 SQL migrations, one per macro that needs it
├── .github/workflows/       # pr-checks.yml (M5), deploy.yml (M12)
├── docs/
├── wrangler.toml
└── package.json
```

---

## Environment Variables

| Variable | Description | Example |
|----------|-------------|---------|
| `APP_URL` | Public base URL | `https://plug-anything.<account>.workers.dev` |
| `INGEST_TOKEN` | Bearer token for `POST /admin/ingest` (secret) | 64 hex chars |
| `KEY_ENCRYPTION_KEY` | AES-256 key for contributor API keys, base64 (secret) | 44 chars base64 |
| `TEST_MONTHLY_CAP_USD` | Global monthly cap for tests we pay | `20` |
| `TEST_MODEL` | Reference model for our tests (spike-M7-d1) | `claude-haiku-5-5` |
| `ANTHROPIC_API_KEY` | Project key for measured tests (secret) | — |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | GitHub OAuth app for contributor sign-in (M8; secret) | — |
| `ARD_SIGNING_KEY` | Optional P-256 private JWK that signs ARD trust manifests (M27; secret) | `npm run ard-key` |
| `SESSION_SECRET` | HMAC key for the contributor session cookie (secret) | 64 hex chars |

Local: `.dev.vars` (gitignored), template in `.dev.vars.example`.

---

## I/O Schema — Main Flows

**Ingest (on merge):**
```
skills/<id>/ → pipeline bundle {files, sha256} → POST /admin/ingest
→ R2 files/<sha256> + D1 skills/skill_versions/skill_files + Vectorize upsert → status "unverified"
```

**Search (hub):**
```
MCP tools/call search {query, context?, maxTokenBudget?} → Vectorize + D1 filters → verified first
→ results [{id, title, url, skillUri, serverUrl, status, score?}]
MCP tools/call fetch {id} → full SKILL.md + metadata
```

**Load (per skill):**
```
/s/<id>/mcp: skills/list → skills/get skill://<id>/SKILL.md → resources/read skill://<id>/<file>
```

**Measured test:**
```
merge → enqueue TEST_JOBS {skillId, versionId, keyMode} → with/without runs on declared model → judge
→ test_runs + skills.score/score_model → status "verified"
```

---

## Commands

```bash
npm run dev                          # wrangler dev (local D1/R2/KV/Queues)
npm test                             # Vitest
npm run typecheck                    # tsc --noEmit
npm run pipeline -- skills/<id>      # run PR checks locally on one skill
npm run discover                     # refresh config/external-skills.json from ARD finders (M29)
npx wrangler d1 migrations apply DB --local   # apply migrations (--remote on prod)
npx wrangler deploy                  # deploy
```

---

## Operational Notes

- SEP-2640 comes from `@modelcontextprotocol/server/ext/skills` (spike M2): custom `SkillSource` on D1 + R2, `createMcpHandler` per request, `nodejs_compat`. `attach` is experimental: pin exact versions.
- Skill ids are paths (`martial-arts/kung-fu`); the last segment equals the Agent Skills `name`.
- SEP-2640 limits: 512 files and 16 MiB per skill — enforced by the pipeline, re-checked on ingest.
- Ranking: verified before unverified, then semantic similarity; never similarity alone (search poisoning).
- Test method: archived spike M4 (`docs/archive/translator-v2/docs/spike-M4.md`): 3 tasks + assertions + LLM judge, with vs. without the skill.
- Registry & discovery (M9) vendor exact versions in `worker/test/schemas/`: `server.json` schema `2025-12-11` (`static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json`), MCP Registry OpenAPI `info.version 2025-12-01` (paths `/v0.1/...`, also served under `/v0`), Agent Skills Discovery RFC v0.2.0 (`$schema` `https://schemas.agentskills.io/discovery/0.2.0/schema.json`; schema not vendored: not resolvable when fetched). Bodies are cached in KV per generation; `ingestSkill` bumps the generation.
