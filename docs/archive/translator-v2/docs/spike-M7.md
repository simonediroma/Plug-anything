# Spike M7 — Conversion API, downloads and free quota

**Kind:** DECISION
**Status:** OPEN
**Macro blocked:** M7
**Created by:** /cdp:spec-to-code on 2026-12-09

---

## d1 — Question

How many tested conversions are free per account: 4 or 5?

### Why the PRD doesn't answer it

§9 says "4-5 conversioni testate gratuite"; §10 lists "soglia gratuita esatta (4 o 5)" as open.

### Options

- A — 4 — impact: `FREE_TESTED_CONVERSIONS=4` in `wrangler.toml`
- B — 5 — impact: same variable = 5

### Generator's default

A — 4: lower exposure until real test costs are measured (spike M4).

### Decision (to be filled by the author)

**Chosen:** [A / B / other]
**Rationale:** [...]
**PRD section to update:** [§9 — mandatory]

### Impact on other macros

M12 (credits panel shows the number) — no code change.

---

## d2 — Question

Above which estimated cost is a test never free ("le più costose a pagamento")?

### Why the PRD doesn't answer it

§9 says the costlier conversions are paid, without a threshold; §10 "Prezzi" open.

### Options

- A — fixed cap per test request, e.g. 0.50 USD estimated — impact: `FREE_COST_CAP_USD=0.5`
- B — no cap, every free credit valid whatever the cost — impact: `FREE_COST_CAP_USD` unset

### Generator's default

A — 0.50 USD, revisited after spike M4 measures real costs.

### Decision (to be filled by the author)

**Chosen:** [A / B / other]
**Rationale:** [...]
**PRD section to update:** [§9 — mandatory]

### Impact on other macros

M12 shows "This test is too large for a free credit" when the cap applies.
