# M9 — Payments with Stripe

## Context
Depends on: M7 complete. Expected state: `users.paid_credits`, `consumeTestCredit`, router, `requireUser`.

## Existing modules to read first
1. `worker/lib/quota.js` (M7)
2. `worker/lib/router.js` (M5) — webhook needs the raw body

## Objective
Sell packs of tested conversions with Stripe Checkout and credit them to the user through a verified, idempotent webhook.

## Out of scope (do not do)
- Subscriptions, invoices UI, refunds flow; UI (M12)

## Acceptance criteria
- [ ] `POST /api/billing/checkout {pack}` creates a Checkout Session via `fetch` to Stripe and returns `{url}`; packs and prices: ⏳ DECISION PENDING (spike-M9-d1) — Test: `worker/api/billing.test.js` (Stripe mocked)
- [ ] `POST /api/billing/webhook` verifies `Stripe-Signature` (HMAC-SHA256 on the raw body, 5-minute tolerance); invalid → `400`
- [ ] `checkout.session.completed` marks the payment `paid` and adds the pack's credits to `users.paid_credits` exactly once (replaying the same event changes nothing)
- [ ] Currency and tax handling: ⏳ DECISION PENDING (spike-M9-d2)
- [ ] Test: `npm test`

## Data contract

| Entity.field | Type | Required | Constraints / validation | Introduced in |
|---|---|---|---|---|
| `payments.id` | `TEXT` PK | yes | UUID | this macro |
| `payments.user_id` | `TEXT` FK → `users.id` ON DELETE RESTRICT | yes | keep payment records | this macro |
| `payments.stripe_session_id` | `TEXT` UNIQUE | yes | — | this macro |
| `payments.stripe_event_id` | `TEXT` UNIQUE | no | idempotency | this macro |
| `payments.pack` | `TEXT` | yes | id from `worker/lib/packs.js` | this macro |
| `payments.credits` | `INTEGER` | yes | > 0 | this macro |
| `payments.amount_cents` | `INTEGER` | yes | > 0 | this macro |
| `payments.currency` | `TEXT` | yes | ISO 4217 lowercase | this macro |
| `payments.status` | `TEXT` enum `PaymentStatus { pending, paid, failed }` | yes | CHECK | this macro |
| `payments.created_at` | `INTEGER` | yes | — | this macro |

## Files that will be created or modified
- `migrations/0005_payments.sql`
- `worker/lib/packs.js` — pack catalogue (from spike-M9-d1)
- `worker/lib/stripe.js` — `createCheckoutSession`, `verifySignature`
- `worker/api/billing.js`
- `worker/index.js`; `worker/api/billing.test.js`, `worker/lib/stripe.test.js`

## Doubt-Driven Review — run before writing code
Apply `CLAUDE.md` §6:
- SDK vs fetch — default: plain `fetch` + WebCrypto signature check (no dependency).
- Credit on `checkout.session.completed` vs `payment_intent.succeeded` — default: session completed with `payment_status = paid`.
- Payment row on user deletion — default: RESTRICT (accounting records kept).

## Implementation — TDD
Write the failing test → implement → refactor.

## API Contract
- `POST /api/billing/checkout` — logged in — `200`
  - Request: `{"pack":"<id>"}` · Response: `{"url":"https://checkout.stripe.com/…"}`
  - Errors: `400 unknown-pack`, `401`
- `POST /api/billing/webhook` — Stripe only (signature) — `200 {"received":true}` · Errors: `400 invalid-signature`

## Pre-PR Gate
Apply `CLAUDE.md` §8 (5-axis review). Security checklist mandatory: yes.
- [ ] Raw body read before any JSON parsing in the webhook
- [ ] Credits updated and event id stored in one D1 batch
