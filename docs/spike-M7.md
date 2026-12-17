# Spike M7 — Measured tests → "verified"

**Kind:** DECISION
**Status:** OPEN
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

**Chosen:** [A / B / C / other]
**Rationale:** [...]
**PRD section to update:** [§3 Contributions / Success Metrics]

### Impact on other macros

[TO BE FILLED — or "none"] (M8 key model field; UI-1 score label)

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

**Chosen:** [A / B / C: $___]
**Rationale:** [...]
**PRD section to update:** [§3 Contributions; §10 remove "Global monthly cap"]

### Impact on other macros

[TO BE FILLED — or "none"]
