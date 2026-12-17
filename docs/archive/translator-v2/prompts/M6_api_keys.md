# M6 — Encrypted custody of user API keys

## Context
Depends on: M5 complete. Expected state: router, `requireUser`, `users` table.

## Existing modules to read first
1. `worker/lib/router.js`, `worker/lib/session.js` (M5)
2. `migrations/0001_auth.sql` (M5)

## Objective
Let a logged-in user save, list and delete API keys for test providers. Keys are encrypted with AES-GCM; only the test runner (M8) decrypts them.

## Out of scope (do not do)
- Using the keys to call LLMs (M8); UI (M12)
- Providers for Muse/Dots (added by M2b if they need a key)

## Acceptance criteria
- [ ] `POST /api/keys` stores `ciphertext` ≠ key, random 12-byte IV per key, `last4` only in clear — Test: `worker/api/keys.test.js`
- [ ] `GET /api/keys` returns `[{id, provider, last4, createdAt}]` and never the key or ciphertext
- [ ] `DELETE /api/keys/:id` of another user's key → `404`; own key → `204`
- [ ] `decryptKey(env, row)` round-trips; a wrong `KEY_ENCRYPTION_KEY` throws — Test: `worker/lib/crypto.test.js`
- [ ] Test: `npm test`

## Data contract

| Entity.field | Type | Required | Constraints / validation | Introduced in |
|---|---|---|---|---|
| `api_keys.id` | `TEXT` PK | yes | UUID | this macro |
| `api_keys.user_id` | `TEXT` FK → `users.id` ON DELETE CASCADE | yes | — | this macro |
| `api_keys.provider` | `TEXT` enum `KeyProvider { openai, meta, openrouter }` | yes | CHECK constraint; one key per user per provider (UNIQUE user_id, provider; POST replaces) | this macro |
| `api_keys.ciphertext`, `api_keys.iv` | `TEXT` | yes | base64 | this macro |
| `api_keys.last4` | `TEXT` | yes | last 4 chars of the key | this macro |
| `api_keys.created_at` | `INTEGER` | yes | unix seconds | this macro |

## Files that will be created or modified
- `migrations/0002_api_keys.sql`
- `worker/lib/crypto.js` — `encryptKey(env, plain)`, `decryptKey(env, row)` (WebCrypto AES-GCM 256)
- `worker/api/keys.js`
- `worker/index.js` — register routes
- `worker/api/keys.test.js`, `worker/lib/crypto.test.js`

## Doubt-Driven Review — run before writing code
Apply `CLAUDE.md` §6:
- Key derivation — default: `KEY_ENCRYPTION_KEY` is the raw 32-byte key (base64), imported once per request; no KDF.
- Replace vs keep history — default: one key per provider, POST replaces (UPSERT).
- Validation — default: 20-300 chars, no whitespace; no live check against the provider in this macro.

## Implementation — TDD
Write the failing test → implement → refactor.

## API Contract
- `POST /api/keys` — logged in — `201`
  - Request: `{"provider":"openai","key":"sk-…"}` · Response: `{"id":"…","provider":"openai","last4":"a1b2"}`
  - Errors: `400 invalid-provider | invalid-key`, `401 unauthenticated`
- `GET /api/keys` — logged in — `200 [{"id","provider","last4","createdAt"}]`
- `DELETE /api/keys/:id` — logged in, owner only — `204` · Errors: `404 not-found`

## Pre-PR Gate
Apply `CLAUDE.md` §8 (5-axis review). Security checklist mandatory: yes.
- [ ] No code path logs the request body of `POST /api/keys`
- [ ] `decryptKey` is exported only for `worker/tests/` use (not wired to any route)

## Notes for Claude Code
- Losing `KEY_ENCRYPTION_KEY` makes every key unreadable: document this in `docs/architecture.md` Operational Notes if not already there.
