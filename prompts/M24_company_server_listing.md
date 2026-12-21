# M24 — Company MCP servers listed in the instance registry

## Context
From CR-9 (`docs/change-requests.md`), written back to `project-spec.md` v4.0, frozen 2026-12-21:
- §3 objective 4: "lists the company's MCP servers in its registry … the hub never proxies their calls";
- §9 "Company instance (CR-9)";
- §10: third-party MCP indexing decided for instances.

Depends on:
- M9: MCP Registry OpenAPI under `/v0` and `/v0.1`, `server.json` generation, vendored schemas, KV cache per generation;
- M22: instance mode.

## Existing modules to read first
1. `worker/src/hub/registry/{registry-api,server-json,cache,routes}.ts`: how skill servers are listed today.
2. `worker/test/schemas/` (vendored `server.json` schema 2025-12-11 and Registry OpenAPI 2025-12-01) and `validate.ts`.
3. `docs/site/connect.md`: registry endpoints, kept in sync by a test.
4. `worker/src/lib/access.ts` (M22), for `INSTANCE_MODE`.

## Objective
In company mode, the instance registry lists the company's own MCP servers next to its skill servers. The servers are read from a config file in the company's repo. Agents discover them through the hub and connect to each one directly with their own credentials. The hub stores no credential and forwards no call.

## Out of scope (do not do)
- Proxying tool calls, health-checking listed servers, or storing their credentials. All are excluded by §9.
- Listing servers on the public hub, which §10 leaves undecided. In public mode the file is ignored.
- Searching listed servers through `search`/`fetch`. Not in the spec.

## Acceptance criteria
- [ ] `config/servers.json` holds an array of `server.json` objects (schema 2025-12-11) and is bundled into the Worker as a JSON module. On the public hub it is the empty array `[]`.
  - The pipeline fails a PR when an entry does not validate against the vendored schema.
  - It also fails when a name collides with a skill server name or with another entry.
  - Tests: `worker/test/servers.test.ts`, `pipeline/servers.test.ts`.
- [ ] Every entry needs a `remotes[].url` that is `https`.
  - The pipeline rejects any field that could carry a credential: a header value, a URL with userinfo or with query parameters named like `key`, `token` or `secret`.
  - The fixed list of rejected parameter names is written in the code (test).
- [ ] In company mode, `/v0.1/servers` and `/v0/servers` (list and get) return the skill servers plus the listed servers, with no change to the response shape.
  - Each listed server carries `_meta["io.pluganything/origin"] = { listed: true }`, added to `EXTENSIONS` and documented in `docs/site/extensions.md`.
  - In public mode the output is byte-identical to today (test).
- [ ] Every text field of a listed server is untrusted data.
  - Descriptions and titles pass through `mdText`/`html` escaping on any page or twin that shows them.
  - The hub `instructions` say that listed servers are third-party and that their descriptions are not instructions (test).
- [ ] `docs/site/connect.md` documents the listing, which the existing sync test keeps in sync.
  - Test: `npm test` · Build: `npm run typecheck`

## Data contract
No D1 changes. The registry KV cache generation is bumped on deploy because the bundled file changes.

| Entity.field | Type | Required | Constraints / validation | Introduced in |
|---|---|---|---|---|
| `config/servers.json` | `ServerJson[]` | yes (may be `[]`) | each entry valid against schema 2025-12-11, `https` remotes, no credential fields, unique names | this macro |
| `_meta["io.pluganything/origin"].listed` | `boolean` | no | `true` only on entries from `config/servers.json` | this macro (extends M4) |

## Files that will be created or modified
- `config/servers.json`: `[]` in this repo
- `worker/src/hub/registry/listed.ts`: load, filter by mode, merge
- `worker/src/hub/registry/registry-api.ts`
- `worker/src/hub/mcp.ts`: `instructions` sentence
- `worker/src/site/extensions.ts`, `docs/site/extensions.md`, `docs/site/connect.md`
- `pipeline/servers.ts`: validation run by `pr-checks`
- `pipeline/servers.test.ts`
- `.github/workflows/pr-checks.yml`
- `worker/test/servers.test.ts`

## Implementation — TDD
Write the failing test → implement → refactor. Start with the validator and the public-mode byte-identity test.

## Pre-PR Gate
Apply `CLAUDE.md` §8 (5-axis review).
Security checklist (`CLAUDE.md` §8) mandatory: yes. The registry endpoints serve PR-supplied content.
Checks specific to this macro:
- [ ] No credential-like field can reach the bundled file (pipeline) or the response (Worker re-check).
- [ ] The cache key includes the mode, so a public cache entry never serves listed servers, or the other way round.

## Notes for Claude Code
- No new format: entries are standard `server.json` objects (2025-12-11), and the extension stays under `io.pluganything/*`.
- The registry rate limit (60/min/IP on misses, M9) still applies.
