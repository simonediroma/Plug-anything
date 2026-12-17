# Spike M13 — Gallery and marketer path

**Kind:** DECISION
**Status:** OPEN
**Macro blocked:** M13
**Created by:** /cdp:spec-to-code on 2026-12-09

---

## d1 — Question

How does a marketer search the gallery "per bisogno": free-text search, or curated categories (e.g. "campaign brief", "editorial plan")?

### Why the PRD doesn't answer it

§2 marketer path step 1 gives examples of needs but no taxonomy.

### Options

- A — free-text search on name + description — impact: none beyond M10
- B — curated categories assigned by the author — impact: new column `gallery_entries.categories` (M10) + admin editing

### Generator's default

A — no taxonomy to maintain in v1.

### Decision (to be filled by the author)

**Chosen:** [A / B / other]
**Rationale:** [...]
**PRD section to update:** [§2 — mandatory]

### Impact on other macros

B changes M10 data contract.
