# Spike M7 — Measured tests → "verified"

**Kind:** DECISION
**Status:** RESOLVED
**Macro blocked:** M7
**Created by:** /cdp:spec-to-code on 2026-12-17

---

## d1 — Question

On which model(s) do we run the measured test that makes a skill "verified" and whose name we show next to the score?

### Why the PRD doesn't answer it

§3 and §5 require the score to declare model and tasks, but no section names the models.

### Options

- A — One reference model, cheap and widely used (e.g. a small OpenAI or Claude model) — impact: one key, lowest cost, score says "on <model>"
- B — Two models from different families (one closed, one open-weight via OpenRouter) — impact: two keys, ~2× cost, two scores per skill
- C — Contributor chooses with BYOK; our free tests use the reference model of A — impact: M8 must store the model with the key

### Generator's default

A, with C for BYOK. One declared model keeps the score readable and the cost bounded; BYOK lets contributors add more.

### Decision (to be filled by the author)

**Chosen:** A + C — one reference model for our free tests: Claude Haiku 5.5 (`claude-haiku-5-5`, Anthropic API); with BYOK the contributor may choose the model
**Rationale:** Author accepted the generator's default (2026-12-17). One declared model keeps the score readable and the cost bounded; Haiku 5.5 is the cheapest current Claude model. Model id is a config value, changeable without a spec change.
**PRD section to update:** [§3 Contributions / Success Metrics]

### Impact on other macros

M8: a BYOK key may carry a chosen model (`contributor_keys.model`, optional, default = reference model). UI-1: score label shows the model id.

---

## d2 — Question

What is the global monthly cap (USD) for the tests we pay for, and what happens to the queue when it is reached?

### Why the PRD doesn't answer it

§10 lists the cap value as open (owner: author).

### Options

- A — $20/month; over the cap, jobs wait in the queue until the next month (skills stay "unverified")
- B — $50/month; same behaviour
- C — Another value

### Generator's default

A. Low enough to be safe while volumes are unknown; waiting jobs are visible on the skill page.

### Decision (to be filled by the author)

**Chosen:** A — $20/month; over the cap jobs wait until the next month (skills stay "unverified")
**Rationale:** Author accepted the generator's default (2026-12-17).
**PRD section to update:** [§3 Contributions; §10 remove "Global monthly cap"]

### Impact on other macros

none (M7 only: `TEST_MONTHLY_CAP_USD=20`).
