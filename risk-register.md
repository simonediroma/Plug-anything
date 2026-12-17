# Risk Register — Plug-Anything

## Verdict

| Artifact | Verdict | Date |
|---|---|---|
| project-spec.md | proceed | 2026-12-17 |

## The principal risk

The product rests on an audience and on clients that barely exist today: few clients support SEP-2640, and autonomous agents that load skills on their own may not exist yet. v1 holds only if agent builders find value in the hub even without dynamic loading; otherwise the platform stays a catalog nobody connects to.

## Risks

| # | Artifact | Category | Risk | Sev | Prob | Basis | Triage proposed | Triage confirmed | Cheapest test | Status |
|---|---|---|---|---|---|---|---|---|---|---|
| R1 | project-spec.md | objective-gap | Without targets or anti-bot filters, the success metrics can't tell whether the product works and inflate with looping calls and low-value skills | M | H | §3 Success Metrics without targets; KPIs ignored for now | ACCEPT | ACCEPT | Before launch: define 1 non-inflatable metric (e.g. verified skills used by ≥ N distinct hosts) | accepted · 2026-12-17 |
| R2 | project-spec.md | claim | A malicious skill slips past the automated scan and an autonomous agent self-approves it: the damage starts from our catalog | H | M | No mandatory human review (critique 5); defense = scan + "not guaranteed" declaration | MONITOR | | Red team: 20 skills with hidden injections against the scan, count how many pass | open · cycle 1 |
| R3 | project-spec.md | channel | The `search`/`fetch` fallback for clients without SEP-2640 is untested: it may not be enough for those clients to use a skill | M | M | [not yet attacked] | MONITOR | | Connect the hub to 2 clients without SEP-2640 (e.g. ChatGPT, Cursor) and complete a task with a skill | open · cycle 1 |
| R4 | project-spec.md | audience-fit | "Agent" contributions still need a PR from a human GitHub account: for an autonomous agent the submission flow may be impractical | M | M | [not yet attacked] | MONITOR | | Have an agent create and submit a skill with the meta-skill, count the steps that need a person | open · cycle 1 |

## Act now

None.

## Monitor

- **R2** — signal: a skill with an injection passes the scan in the red team.
- **R3** — signal: a client without SEP-2640 can't use the skill through `search`/`fetch`.
- **R4** — signal: more than one mandatory human step in submission.

## Track

- **R1** — accepted · 2026-12-17. Reason: "we're ignoring KPIs for now" (author). Mitigation: declared in §10.

## Declassamenti

## Retired
