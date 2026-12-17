# M2 — Conversion, static estimate and cost

## Context
Depends on: M1 complete. Expected state: `targets/*.json`, `core/parse.js`, `fixtures/sample-plugin/`.

## Existing modules to read first
1. `prototype/pluganything.py` — link rewriting, fidelity regexes (a/b/c), `requirements()`, `WEIGHTS`, `compat()`, `plugin_score()`
2. `core/parse.js`, `core/targets.js` (M1)

## Objective
Turn a `ParseResult` into the punch card files of one target, and compute per component × target the static estimate, the plugin score and the estimated cost of a test.

## Out of scope (do not do)
- Measured tests (M4/M8); Muse, Dots, Duet formats (M2b)
- Zip packaging (M7)

## Acceptance criteria
- [ ] `convert(parsed, id)` for `chatgpt`, `openweight`, `api` matches snapshots in `core/__snapshots__/` — Test: `core/convert.test.js`
- [ ] A skill whose instructions exceed `maxChars` puts the overflow in `knowledge/<name>.md` and returns warning `over-limit`; no text is lost (sum of output chars ≥ input chars)
- [ ] `pluginScore([90, 60]) === 71` and confidence thresholds 85/60 hold — Test: `core/analyze.test.js`
- [ ] `estimateCost(parsed, target)` returns `{inputTokens, outputTokens, usd}` with tokens = `ceil(chars/4)` and the target's pricing
- [ ] Test: `npm test`

## Data contract

| Entity.field | Type | Required | Constraints / validation | Introduced in |
|---|---|---|---|---|
| `PunchCard` | `{target: string, files: {path, content}[], warnings: Warning[]}` | — | paths relative to output root | this macro |
| `Score.score` | `number` | yes | integer 0..100 | this macro |
| `Score.confidence` | `enum Confidence { high, medium, low }` | yes | high ≥ 85, medium 60-84, low < 60 | this macro |
| `Score.fidelityClass` | `enum FidelityClass { a, b, c }` | yes | a = plain text, b = loses fidelity, c = needs dynamic support | this macro |
| `Score.kind` | `enum ScoreKind { estimate, measured }` | yes | M2 emits only `estimate` | this macro |
| `ComponentScore` | `{component: string, target: string} & Score` | — | — | this macro |
| `CostEstimate` | `{inputTokens: number, outputTokens: number, usd: number}` | — | usd rounded to 4 decimals | this macro |

## Files that will be created or modified
- `core/convert.js` — `convert(parsed, targetId)`; link rewriting; native target → warning `native-target`, no files
- `core/analyze.js` — `fidelityClass(component)`, `staticScore(component, target)`, `pluginScore(scores)`, `confidenceOf(score)`, `estimateCost(parsed, target, runs = 3)`
- `core/round.js` — `roundHalfUp(x)` = `Math.floor(x + 0.5)`
- `core/convert.test.js`, `core/analyze.test.js`, `core/__snapshots__/`

## Implementation — TDD
Write the failing test → implement → refactor.

## Pre-PR Gate
Apply `CLAUDE.md` §8 (5-axis review). Security checklist mandatory: no.
- [ ] Hooks and unsupported agents appear as warnings in every PunchCard, never dropped silently

## Notes for Claude Code
- `estimateCost` assumes `runs` test prompts per component, output = 1000 tokens per run; spike M4 will replace these numbers.
- `pluginScore` = `roundHalfUp(0.7 * mean + 0.3 * min)`; reused unchanged by M8 for measured scores.
- Formats: chatgpt = `instructions.txt` + `knowledge/`; openweight and api = `system-prompt.md` (all text files inlined in order).
