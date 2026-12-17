# M8 — Contributor BYOK keys

## Context
Depends on: M7 complete. Expected state: test runs with project keys, `key_mode` enum includes `byok`.

## Existing modules to read first
1. `worker/src/tests/consumer.ts`, `budget.ts`
2. `worker/src/lib/llm.ts`

## Objective
Let a contributor provide their own LLM API key so tests on their PRs run on their key, outside our monthly cap. Contributors sign in with GitHub (OAuth), only to manage their keys.

## Out of scope (do not do)
- Any account for hub users; any change to search or skill serving
- Payments

## Acceptance criteria
- [ ] "Sign in with GitHub" (OAuth) creates a signed session cookie (`HttpOnly`, `Secure`, `SameSite=Lax`) holding the GitHub login; `/api/keys` without it → `401` (test with mocked GitHub)
- [ ] A saved key is stored AES-GCM encrypted with a random IV per key; the API never returns it, only `{provider, last4, createdAt}` (test)
- [ ] When a merged skill's `on_behalf_of` has a key, the run uses it with `key_mode='byok'` and is not counted in the monthly cap (test)
- [ ] Deleting a key removes the row; later runs fall back to project keys within the cap (test)
- [ ] Test: `npm test` · Build: `npm run typecheck`

## Data contract
| Entity.field | Type | Required | Constraints / validation | Introduced in |
|---|---|---|---|---|
| `contributor_keys.github_login` | `TEXT` | yes | GitHub login | this macro |
| `contributor_keys.provider` | `TEXT CHECK IN ('openai','anthropic','openrouter')` | yes | PK with `github_login` | this macro |
| `contributor_keys.ciphertext`, `iv` | `BLOB` | yes | AES-GCM, `KEY_ENCRYPTION_KEY` | this macro |
| `contributor_keys.model` | `TEXT NULL` | no | model id for BYOK runs; null = `TEST_MODEL` (spike-M7-d1) | this macro |
| `contributor_keys.last4` | `TEXT` | yes | last 4 chars only | this macro |
| `contributor_keys.created_at` | `TEXT` ISO-8601 | yes | — | this macro |

## Files that will be created or modified
- `migrations/0004_contributor_keys.sql`
- `worker/src/lib/crypto.ts` — AES-GCM encrypt/decrypt
- `worker/src/keys/oauth.ts` — GitHub OAuth (`/auth/github`, `/auth/github/callback`, `/auth/logout`), state param, session cookie signed with `SESSION_SECRET`
- `worker/src/keys/settings-page.ts` — SSR contributor key page (`/contribute/keys`)
- `worker/src/keys/store.ts`, `worker/src/keys/routes.ts`
- `worker/src/tests/consumer.ts` — pick BYOK key when present
- `worker/test/keys.test.ts`

## Doubt-Driven Review — run before writing code
- Key validation on save: one cheap provider call (list models) — default: yes, so bad keys fail at save, not at test time.

## API Contract
- `POST /api/keys` / `GET /api/keys` / `DELETE /api/keys/:provider` — roles: the authenticated contributor (GitHub OAuth session) — success `201`/`200`/`204`
  - Request: `{ "provider": "openai", "key": "sk-..." }` · Response: `{ "provider": "openai", "last4": "abcd", "createdAt": "..." }`
  - Errors: `400` unknown provider / key rejected by provider, `401` not authenticated, `404` no key for provider

## Implementation — TDD
Write the failing test → implement → refactor.

## Pre-PR Gate
Apply `CLAUDE.md` §8. Security checklist mandatory: yes — secrets + endpoints. Key-encryption code needs dedicated review.
- [ ] Key never in logs, errors, responses or queue messages (the consumer decrypts at use)

## Notes for Claude Code
- Spike M8 resolved 2026-12-17: option A (Sign in with GitHub, contributors only). New secrets: `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `SESSION_SECRET`.
- OAuth scope: none beyond public profile (`read:user` not needed); verify `state` to block CSRF.
