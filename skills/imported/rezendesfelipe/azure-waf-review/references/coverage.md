# Coverage

`waf.mjs coverage --run <id> --lang pt-BR` writes `coverage.md` and `coverage.json`. For each pillar it prints: checks in the catalog, evaluated from sealed data, answered by the MCP only (not sealed), answered by the questionnaire, waiting for the questionnaire, not verified by reason, not run, and the number of WAF recommendation ids of the pillar that have at least one check, out of the pillar's total. After the table it lists every not-verified item with its reason and, for the questionnaire items, the question.

The plan may select a subset of pillars. The annex lists the planned pillars (`plannedPillars` in `coverage.json`, `pillars` in `status --json`) and the pillars with at least one collector entry in the manifest (`collectedPillars` in both). An entry can be unverified. Use the table to see how many checks finished and check `sealChecked` before relying on status.

When either coverage file exists, `seal-check` requires both and compares their bytes with coverage regenerated from the validated plan, manifest and current questionnaire answers. Before the first generation, both files may be absent. Removing both is indistinguishable from that initial state. After new answers or a fresh collection, run `coverage` again. It checks the source data before replacing both outputs.

## States of a check

| State | Meaning | Counted as |
|---|---|---|
| `fail` | the query found offenders | evaluated |
| `pass` | evaluated count above zero and no offender | evaluated (not "compliant") |
| `not-applicable` | evaluated count zero | evaluated, never a pass |
| `answered` | the user answered the questionnaire item | questionnaire |
| `needs-questionnaire` | nothing can read it; the question is open | waiting |
| `not-verified` | one of `no-permission`, `scope-incomplete`, `no-api`, `timeout`, `truncated`, `error`, `unanswered` | not verified, by reason |

A failure of a source moves to the next source in the chain, never to `pass`. A subscription under the management group that the identity cannot read, or that is not Enabled, makes the scope incomplete: a clean result becomes `scope-incomplete`, a `fail` stays `fail` with `scopeComplete: false`.

## What to say

"Checks in the catalog are a sample of the pillar's recommendations; X of Y recommendation ids have at least one check." Never a score. Reliability and Operational Excellence will show a large questionnaire or not-verified share because most of their recommendations are practices. `coverage.md` is not sealed by the engine (task 1.22 of the change is open): it is regenerated from the sealed manifest, so run `coverage` again after the last `collect`.
