# Spike M9 — Payments with Stripe

**Kind:** DECISION
**Status:** OPEN
**Macro blocked:** M9
**Created by:** /cdp:spec-to-code on 2026-12-09

---

## d1 — Question

Which packs of tested conversions are sold, and at what price?

### Why the PRD doesn't answer it

§10 "Prezzi": price not fixed, to be set after measuring real costs.

### Options

- A — two packs: 10 tests / 25 tests, priced at measured cost × margin — impact: `worker/lib/packs.js`
- B — single pack (e.g. 10 tests) — impact: same file, one entry
- C — pay per test at estimated cost + fee — impact: M9 checkout amount computed per conversion, different data contract

### Generator's default

B — one pack, simplest Checkout; price set after spike M4.

### Decision (to be filled by the author)

**Chosen:** [A / B / C / other] + prices
**Rationale:** [...]
**PRD section to update:** [§9 — mandatory]

### Impact on other macros

M12 credits panel lists the packs.

---

## d2 — Question

Currency and VAT: EUR or USD, and is Stripe Tax enabled?

### Why the PRD doesn't answer it

§10 mentions GDPR for payments but not currency or tax handling.

### Options

- A — EUR, Stripe Tax on (automatic VAT for EU consumers) — impact: Checkout params `automatic_tax`
- B — USD, no Stripe Tax — impact: none

### Generator's default

A — author and first users are in the EU.

### Decision (to be filled by the author)

**Chosen:** [A / B / other]
**Rationale:** [...]
**PRD section to update:** [§9 — mandatory]

### Impact on other macros

none
