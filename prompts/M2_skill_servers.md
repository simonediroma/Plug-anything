# M2 — SEP-2640 server per skill

## Context
Depends on: M1 (and M3, M5, UI-1 per `HANDOFF.md` order) complete. Expected state: skills ingested into D1 (`skills`, `skill_versions.manifest`, `skill_files`) and R2 (`files/<sha256>`); router with central errors.

Spike M2 (`docs/spike-M2.md`, resolved 2026-12-17) decided: use the **official** SEP-2640 support in `@modelcontextprotocol/server` 2.5.0 (`@modelcontextprotocol/server/ext/skills`) through a custom `SkillSource` backed by D1 + R2, served with `createMcpHandler`. Discarded: `@olaservo/ext-skills` (filesystem discovery, duplicates the SDK) and hand-written SEP-2640 methods. A ~50-line prototype passed `initialize`, `skills/list`, `skills/get` and `resources/read` in `wrangler dev` (appendix of the spike).

## Existing modules to read first
1. `docs/spike-M2.md` — decision, constraints, prototype
2. `worker/src/catalog/store.ts` — `getSkill(id)`, `getVersionFiles(digest)` (M1)
3. `worker/src/catalog/frontmatter.ts` — frontmatter parser (M1)
4. `worker/src/hub/mcp.ts` — how M3 serves `/mcp` (align package and handler style)
5. `node_modules/@modelcontextprotocol/server/dist/extension-*.d.mts` — `SkillSource`, `SkillsExtension`, `SkillsOptions`

## Objective
Every ingested skill is served as its own SEP-2640 MCP server at `/s/<skill-id>/mcp`, from D1 metadata and R2 files, with the digests published at ingest.

## Out of scope (do not do)
- Serving skills on the hub `/mcp` (M4); registry and well-known files (M9)
- Recomputing digests at request time; any write path
- Embodied `_meta` (M11)

## Acceptance criteria
- [ ] `initialize` on `/s/<id>/mcp` declares `capabilities.extensions["io.modelcontextprotocol/skills"]` (test)
- [ ] `skills/list` and `skills/get` return `{uri: "skill://<id>/SKILL.md", frontmatter, resources[{uri, digest: "sha256:<hex>", size}]}` equal to the stored manifest of `current_version` (test)
- [ ] `resources/read skill://<id>/<path>` returns the R2 object `files/<sha256>` taken from the manifest: markdown/text as `text`, anything else as `bytes`; a path not in the manifest → JSON-RPC `-32602`; a manifest entry whose R2 object is missing → logged, answered as not found (tests)
- [ ] Unknown skill id → HTTP `404` in the central error format; skills not yet ingested never reach the MCP layer (test)
- [ ] The SEP-2640 conformance scenarios pass against `wrangler dev` (script `npm run conformance`, documented in `docs/`)
- [ ] Test: `npm test` · Build: `npm run typecheck`

## Data contract
No schema change. Read-only use of M1/M5 tables:
| Entity.field | Type | Used for | Introduced in |
|---|---|---|---|
| `skills.id`, `skills.current_version` | `TEXT` | route match, version to serve | M1 |
| `skill_versions.manifest` | JSON `{files:[{path,digest,size}]}` | `resources[]` of the entry | M1 |
| `skill_files.sha256` | `TEXT` hex | R2 key `files/<sha256>` | M1 |
| frontmatter | parsed from `SKILL.md` (R2) with M1's `frontmatter.ts` | `frontmatter` of the entry | M1 |

## Files that will be created or modified
- `package.json` — `@modelcontextprotocol/server` pinned to `2.5.0` exactly (if M3 has not added it); `zod` as required by the SDK
- `wrangler.toml` — `compatibility_flags = ["nodejs_compat"]`, compatibility date ≥ 2025-05-05
- `worker/src/skills/source.ts` — `skillSource(env, skillId): SkillSource` (list/get/read from D1 + R2)
- `worker/src/skills/server.ts` — route `/s/<id>/mcp`: `new SkillsExtension({ source })`, `createMcpHandler(factory).fetch(req)`
- `worker/src/index.ts` — register the route
- `worker/test/skills.test.ts`
- `scripts/conformance.ts` (or the official runner invocation) + `docs/conformance.md`

## Doubt-Driven Review — run before writing code
- CLAIM: one `McpServer` + `SkillsExtension` per request is cheap enough. DOUBT: SDK import cost, D1 + R2 round-trips per call. RECONCILE: measure CPU per request in `wrangler dev`; if > 50 ms, cache the entry (not file bytes) in KV keyed by version digest — never by skill id.
- CLAIM: `SkillSource.read` needs no digest check. DOUBT: R2 object overwritten or corrupted. RECONCILE: keys are the sha256 (M1), so a key can only hold that content; keep it, and add a test that `read` never builds a key from the request path.
- CLAIM: `attach` is stable enough. DOUBT: marked `@experimental` in the SDK. RECONCILE: exact pin + one wrapper module (`server.ts`), so a breaking minor touches one file.

## Implementation — TDD
Write the failing test → implement → refactor.

## Pre-PR Gate
Apply `CLAUDE.md` §8. Security checklist mandatory: yes — public endpoint serving untrusted content.
- [ ] Skill id validated against the M1 id regex before any D1/R2 call
- [ ] File content never interpreted, rendered or logged
- [ ] Rate limiting on `/s/*/mcp` (KV, same helper as M3)

## Notes for Claude Code
- Prototype in `docs/spike-M2.md` appendix: start from it, replace the in-memory `STORE` with D1/R2.
- Build the entry from the stored manifest; do not call `skillEntry()` per request (it hashes every file). `skillEntry()` may be used in tests to check that stored manifests match what the SDK would compute.
- `createMcpHandler` default `legacy: 'stateless'`: GET/DELETE answer 405 — expected, not a bug.
- M4 and M9 reuse `skillSource()`; export it, never duplicate it.
