# M5 — Login with magic link

## Context
Depends on: M0 complete. Expected state: Worker with `/api/health`, D1 binding `DB`, KV `CACHE`.

## Existing modules to read first
1. `worker/index.js`, `wrangler.toml` (M0)
2. `docs/architecture.md` — env vars, error format

## Objective
Accounts by email: request a single-use link, verify it, keep a signed session cookie. Introduce the central router and error format every later endpoint uses.

## Out of scope (do not do)
- API keys, quotas, payments (M6, M7, M9); login UI (M12)

## Acceptance criteria
- [ ] `POST /api/auth/request` always answers `202` (no user enumeration), stores only the SHA-256 of a 32-byte token, 15-minute expiry; 6th request in an hour for the same email or IP → `429` — Test: `worker/api/auth.test.js`
- [ ] `GET /api/auth/verify?token=` with a valid unused token creates the user if new, marks the link used, sets `pa_session` (HttpOnly, Secure, SameSite=Lax, 30 days) and redirects `302` to `APP_URL`; reused or expired token → `400 invalid-token`
- [ ] `GET /api/me` → `200 {id, email}` with a valid cookie, `401 unauthenticated` otherwise; `POST /api/auth/logout` clears the cookie
- [ ] Every error from any route has shape `{"error":{"code","message"}}` — Test: `worker/lib/router.test.js`
- [ ] Test: `npm test` · Build: `npx wrangler deploy --dry-run --outdir dist`

## Data contract

| Entity.field | Type | Required | Constraints / validation | Introduced in |
|---|---|---|---|---|
| `users.id` | `TEXT` PK | yes | UUID v4 | this macro |
| `users.email` | `TEXT` UNIQUE | yes | lowercased, trimmed, ≤ 254 chars, basic email regex | this macro |
| `users.created_at` | `INTEGER` | yes | unix seconds | this macro |
| `magic_links.token_hash` | `TEXT` PK | yes | hex SHA-256 | this macro |
| `magic_links.email` | `TEXT` | yes | as `users.email` | this macro |
| `magic_links.expires_at` | `INTEGER` | yes | now + 900 | this macro |
| `magic_links.used_at` | `INTEGER` | no | set once | this macro |
| `Session` (cookie) | `base64url(userId.exp).hmac` | — | HMAC-SHA256 with `SESSION_SECRET` | this macro |

## Files that will be created or modified
- `migrations/0001_auth.sql`
- `worker/lib/router.js` — method+path matching, JSON helpers, central error handler
- `worker/lib/errors.js` — `HttpError(status, code, message)`
- `worker/lib/session.js` — `signSession`, `readSession`, `requireUser(request, env)`
- `worker/lib/ratelimit.js` — `limit(env, key, max, windowSec)` on KV
- `worker/lib/email.js` — `sendMagicLink(env, email, url)`
- `worker/api/auth.js` — handlers
- `worker/index.js` — route through the router
- `worker/api/auth.test.js`, `worker/lib/router.test.js`

## Doubt-Driven Review — run before writing code
Apply `CLAUDE.md` §6:
- Email sending — default: Cloudflare Email Service binding `EMAIL` declared in `wrangler.toml`. Verify it is available on the account; if not, stop and ask (fallback candidate: a transactional provider over `fetch`).
- Stateless signed cookie vs sessions table — default: stateless cookie (logout = cookie cleared; no server-side revocation in v1).
- Token comparison — default: look up by hash (constant-time by construction), never compare raw tokens.

## Implementation — TDD
Write the failing test → implement → refactor.

## API Contract
- `POST /api/auth/request` — public — `202`
  - Request: `{"email":"ada@example.com"}` · Response: `{"ok":true}`
  - Errors: `400 invalid-email`, `429 rate-limited`
- `GET /api/auth/verify?token=<hex>` — public — `302` to `APP_URL` · Errors: `400 invalid-token`
- `GET /api/me` — logged in — `200 {"id":"…","email":"…"}` · Errors: `401 unauthenticated`
- `POST /api/auth/logout` — any — `200 {"ok":true}`

## Pre-PR Gate
Apply `CLAUDE.md` §8 (5-axis review). Security checklist mandatory: yes — public endpoints with user input.
- [ ] Token and cookie never logged; `SESSION_SECRET` read from env only
- [ ] Email in the link URL is not echoed back into HTML

## Notes for Claude Code
- Unauthenticated users can still convert (M7); login is needed only for tests, keys and payments.
