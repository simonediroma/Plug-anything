# M23 — Per-agent tokens for company instances

## Context
From CR-9 (`docs/change-requests.md`), written back to `project-spec.md` v4.0. It covers §3 objective 4 ("a revocable per-agent token on `/mcp`, usage logged per token") and §9 "Company instance (CR-9)". The spec was frozen on 2026-12-21.

Depends on M22: instance mode, the Access gate and `AccessIdentity`. People keep using Access SSO. Each autonomous agent gets its own revocable token, so the company can see and cut off one agent's access without touching the others.

## Existing modules to read first
1. `worker/src/lib/access.ts` and the gate in `worker/src/index.ts` (M22).
2. `worker/src/keys/{routes,settings-page}.ts`: a form-based settings page with CSRF checks, `private, no-store`, noindex. Mirror it.
3. `worker/src/admin/log.ts`: the activity log in Analytics Engine `plug_anything_activity`.
4. `worker/src/lib/crypto.ts`.
5. `docs/lessons.md`, CR-3 entry: validate every claim on read.

## Objective
In company mode, the MCP routes `/mcp` and `/s/<id>/mcp` accept either an Access JWT or `Authorization: Bearer <agent token>`. People signed in through Access create, list and revoke agent tokens on `/admin/agents`. Every MCP call made with a token is logged under that token's id.

## Out of scope (do not do)
- Tokens on the public hub: it stays open, and tokens exist only in company mode.
- Per-token permissions or scopes: a token grants the same read access as the instance's MCP routes.
- Listing company MCP servers (M24).

## Acceptance criteria
- [ ] Token creation:
  - a token is `pa_agt_` followed by 32 random bytes in base64url;
  - D1 stores only its SHA-256 hash;
  - the plain token is shown once, on the create response page, and never again.

  Test: `worker/test/agent-tokens.test.ts`.
- [ ] In company mode, `/mcp` and `/s/<id>/mcp` accept a non-revoked token:
  - the hash is compared in constant time;
  - a revoked or unknown token gets 401 in the central error format;
  - every other route still requires Access.

  Tests cover a valid, a revoked, an unknown and a malformed token, and a token presented on a site route, which gets 401.
- [ ] `/admin/agents` (Access required; GET lists, POST creates, POST `/admin/agents/revoke` revokes):
  - lists the name, creator (Access `email` or `sub`), creation date, last use and revocation date;
  - uses plain forms with an Origin / Sec-Fetch-Site check;
  - sends `private, no-store` and noindex;
  - in public mode, every `/admin/agents` route answers 404.

  Tests.
- [ ] Every MCP request made with a token writes one activity-log event with the token id (never the token) and the MCP method, and updates `last_used_at` at most once a minute. Test.
- [ ] `docs/deploy-setup.md` → "Company instance" explains how to issue and revoke agent tokens and how an agent sends one.
  - Test: `npm test` · Build: `npm run typecheck`

## Data contract

| Entity.field | Type | Required | Constraints / validation | Introduced in |
|---|---|---|---|---|
| `agent_tokens.id` | `TEXT` PK | yes | random UUID | this macro |
| `agent_tokens.name` | `TEXT` | yes | 1–80 chars, trimmed, rendered escaped | this macro |
| `agent_tokens.token_hash` | `TEXT UNIQUE` | yes | hex SHA-256 of the full token | this macro |
| `agent_tokens.created_by` | `TEXT` | yes | `AccessIdentity.email ?? sub` | this macro |
| `agent_tokens.created_at` | `TEXT` | yes | ISO 8601 | this macro |
| `agent_tokens.last_used_at` | `TEXT` | no | ISO 8601 | this macro |
| `agent_tokens.revoked_at` | `TEXT` | no | set once, never cleared | this macro |

New migration: use the next free number when you open the PR (M20 also adds one). There is no delete: a revoked row stays for audit.

## Files that will be created or modified
- `migrations/0009_agent_tokens.sql`
- `worker/src/agents/store.ts`: create, verify and revoke
- `worker/src/agents/routes.ts`
- `worker/src/agents/page.ts`
- `worker/src/index.ts`: token path in the gate for MCP routes only, plus the `agents` routes
- `worker/src/admin/log.ts`: `tokenId` field
- `docs/deploy-setup.md`
- `worker/test/agent-tokens.test.ts`

## Doubt-Driven Review — run before writing code
Apply `CLAUDE.md` §6 (HIGH: authentication and secrets).
- Hashing: plain SHA-256, no salt. The token carries 256 bits of entropy, so a salted, slow hash buys nothing. DOUBT: if the D1 table leaks, a hash cannot be replayed as a token; this holds.
- Which routes take a token: MCP routes only. DOUBT: a token that opens the site or the admin pages would let one leaked agent key reach the human-only areas.
- Where `last_used_at` is written: throttled to once a minute through KV. DOUBT: a D1 write on every call costs latency and write volume.

## Implementation — TDD
Write the failing test, implement, then refactor. Start with the token verifier and the gate.

## API Contract
- `POST /admin/agents`: Access user only. Success: 200, an HTML page that shows the token once.
  - Request: form `name=<1–80 chars>`
  - Errors: `400` empty or too long name · `401` no Access · `403` Origin check failed · `404` public mode
- `POST /admin/agents/revoke`: Access user only. Success: 303 to `/admin/agents`.
  - Request: form `id=<uuid>`
  - Errors: `400` malformed id · `404` unknown id or public mode
- MCP routes: an `Authorization: Bearer pa_agt_…` header is accepted in company mode. No new fields in MCP responses.

## Pre-PR Gate
Apply `CLAUDE.md` §8, with the 5-axis review in its frontend version for the admin page.
Security checklist (`CLAUDE.md` §8) mandatory: yes (authentication, forms, a new secret type).
Checks specific to this macro:
- [ ] A token never appears in logs, error bodies, D1 or a URL.
- [ ] The comparison runs in constant time over the hash.
- [ ] The token name is rendered escaped (`html` template).

## Notes for Claude Code
- Reuse the CSRF and form pattern from `keys/` instead of inventing a new one.
- Usage logging serves the company's own audit. On the public hub, nothing changes.
