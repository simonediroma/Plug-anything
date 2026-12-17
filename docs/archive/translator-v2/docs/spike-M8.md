# Spike M8 — Running measured tests

**Kind:** DECISION
**Status:** OPEN
**Macro blocked:** M8
**Created by:** /cdp:spec-to-code on 2026-12-09

---

## d1 — Question

If every run of a test paid with a free or paid credit fails (provider down, our bug), is the credit given back?

### Why the PRD doesn't answer it

§9 defines free and paid conversions but not what happens when a test produces no result.

### Options

- A — refund automatically when all runs fail — impact: M8 calls `refundTestCredit`
- B — no refund; user can retry only by paying again — impact: none

### Generator's default

A — a failed test that produced nothing should not cost the user.

### Decision (to be filled by the author)

**Chosen:** [A / B / other]
**Rationale:** [...]
**PRD section to update:** [§9 — mandatory]

### Impact on other macros

none
