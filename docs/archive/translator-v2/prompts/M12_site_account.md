# M12 — Site: account, keys, credits, tests

## Context
Depends on: M6, M8, M9, M11 complete. Expected state: auth, keys, quota, billing, tests APIs; site components.

## Existing modules to read first
1. `site/app.js`, `site/api.js`, `site/components/*` (M11)
2. API contracts in `prompts/M5_auth_magic_link.md`, `M6_api_keys.md`, `M8_test_runner.md`, `M9_stripe_payments.md`

## Objective
Add the logged-in experience: email login, API key management, credit balance and purchase, starting a test on a conversion and showing measured results next to the estimate.

## Out of scope (do not do)
- Gallery pages (M13); any change to API behaviour

## Acceptance criteria
- [ ] Login form posts the email and shows "Check your inbox" whatever the answer (except 429) — Test: `site/account.test.js`
- [ ] Keys panel lists `provider + ••••last4`, adds and deletes keys; the key input is `type=password`, cleared after save, never stored in `localStorage`
- [ ] Credits panel shows `freeUsed/freeTotal` and paid credits; "Buy" redirects to the Checkout URL
- [ ] "Run test" on a conversion lets the user choose free credit or own keys, then polls `/results` every 5 s (stops on done/failed) and switches badges to measured scores — Test: `site/tests.test.js`
- [ ] Test: `npm test`

## Data contract
No data changes.

## Files that will be created or modified
- `site/account.js` — session state from `/api/me`
- `site/components/login-form.js`, `keys-panel.js`, `credits-panel.js`, `test-runner.js`
- `site/app.js` — mount account UI and "Run test"
- `site/account.test.js`, `site/tests.test.js`

## Pre-PR Gate
Apply `CLAUDE.md` §8 (frontend 5-axis review). Security checklist mandatory: yes — sensitive input (API keys).
- [ ] API key value never written to the DOM after submit, never logged to console
- [ ] All requests use `credentials: "same-origin"`; no token in URLs except the magic link

## Notes for Claude Code
- Measured vs estimate must be visually distinct and labelled ("Measured" / "Estimate — not tested").
