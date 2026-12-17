# Spike M10 — Gallery

**Kind:** DECISION
**Status:** OPEN
**Macro blocked:** M10
**Created by:** /cdp:spec-to-code on 2026-12-09

---

## d1 — Question

How much does the project spend each week testing gallery repos with its own keys, and how many repos per crawl?

### Why the PRD doesn't answer it

§3 point 6-7: the gallery shows only real tests and is fed by a weekly crawler, but nobody pays for those tests in §9 (local = user keys, site = credits).

### Options

- A — weekly budget in USD (e.g. 5 USD), top repos until the budget is spent — impact: `GALLERY_WEEKLY_BUDGET_USD` var
- B — fixed number of repos (e.g. top 15) regardless of cost — impact: `GALLERY_TOP_N` var
- C — crawler only lists candidates; tests run only for repos requested by users who pay — impact: M10 no auto tests

### Generator's default

A — 5 USD/week, which bounds spend while real costs are unknown.

### Decision (to be filled by the author)

**Chosen:** [A / B / C / other]
**Rationale:** [...]
**PRD section to update:** [§3 point 7 and §9 — mandatory]

### Impact on other macros

docs/deploy-setup.md cost check.
