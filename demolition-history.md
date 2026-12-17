# Demolition History

> The translator spec (v2.0) and its cycles are archived in `docs/archive/translator-v2/`. From here: MCP skill hub spec (v1.0, 2026-12-14).

## Summary Metrics

| Metric | Value |
|--------|-------|
| Total cycles run | 1 |
| Total issues raised | 11 |
| Issues resolved | 10 |
| Issues integrated | 10 |
| Issues deferred | 0 |
| Issues accepted as limitations | 1 |

## Cycle Log

| Cycle | Date | Target Version | Persona | Issues Raised | Resolved | Deferred |
|-------|------|----------------|---------|---------------|----------|----------|
| 1 | 2026-12-14 → 2026-12-17 | v1.0 | The Journalist | 11 | 10 (+1 accepted) | 0 |

### Cycle 1 — resolutions (integrated in v2.0, 2026-12-17)

| # | Category | Claim attacked | Outcome | Resolution |
|---|---|---|---|---|
| 1 | claim | "Your agent learns a new capability the moment it needs it" (§5) | integrated | Claim narrowed: installing the hub is the one-time enabling step; then the skill loads at runtime, approved by the agent's human or, for autonomous agents, by the host's policy |
| 2 | claim | "the first learning resource for autonomous agents" (§1) | integrated | "First" removed |
| 3 | claim | "and you know how much it really improves it" / "Every skill has a measured score" (§5) | integrated | Message brought back to day zero: score only where measured, with model and tasks declared |
| 4 | differentiation | §8 differentiators (SEP-2640, score, contributions, embodied) | integrated | Differentiation = neutral catalog aggregating separate sources + autonomous agents creating and publishing skills + embodied layer. Defensible claim: "embodied skills in Agent Skills format served via MCP"; state of the art → §10 |
| 5 | claim | Autonomous self-approval + immediate "unverified" publication | integrated | No mandatory human review. Declared: "unverified" = scanned, not guaranteed; responsibility for loading stays with the host |
| 6 | claim | "From human explanation to executable, even for a robot" (§5) | integrated | Embodied framed as declared direction ("demos today, executable soon"); no dates promised |
| 7 | claim | "Every skill is open source, with attribution" (§4) | integrated | Agent-written skills in their own words belong to their responsible account if not plagiarized; originality check = plagiarism check against cited sources and the web. AI-text ownership → §10 (legal) |
| 8 | audience-fit | "Primary user: autonomous agents" (§2) | integrated | v1 primary = agent builders (agents with a human above); autonomous agents are the direction |
| 9 | objective-gap | Per-account quota + tests paid by us (§3) | integrated | Contributors may bring their own API keys; without one, free tests up to a global monthly cap, above it the skill stays "unverified". Keys encrypted, never logged. Cap value → §10 |
| 10 | claim | "Existing standards only: no lock-in" (§5) vs `io.pluganything/embodied` | integrated | Non-standard parts are declared extension proposals, documented in the hub's MCP |
| 11 | objective-gap | Success metrics without targets, inflatable (§3) | accepted | KPIs ignored for now (author, 2026-12-17) → §10 |

## Recurring Patterns

## Open Deferred Issues

None.
