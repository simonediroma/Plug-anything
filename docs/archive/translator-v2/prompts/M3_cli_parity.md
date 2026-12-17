# M3 — Python CLI with parity test

## Context
Depends on: M2 complete. Expected state: `core/` parse/convert/analyze with snapshots; `targets/*.json`.

## Existing modules to read first
1. `prototype/pluganything.py` — input loaders (folder, SKILL.md, zip/.skill, `gh:owner/repo@ref/subdir` via codeload), argparse layout
2. `core/parse.js`, `core/convert.js`, `core/analyze.js` (M1-M2)

## Objective
Port parse/convert/analyze/estimate to `cli/pluganything.py` (standard library only), reading `targets/*.json`, and prove with a parity test that it produces the same output as `core/`.

## Out of scope (do not do)
- The `test` subcommand (running measured tests with the user's keys) → belongs to M4 once spike M4 is resolved
- Any network call except `gh:` loading via codeload

## Acceptance criteria
- [ ] `python cli/pluganything.py convert fixtures/sample-plugin -t chatgpt,api -o /tmp/out` writes the same files as `core.convert`
- [ ] `python cli/pluganything.py analyze <input> --json` prints `{components, scores, pluginScores, cost, warnings}` with the same shape and values as `tests/parity/dump.js`
- [ ] Test: `npm run test:parity` — runs `tests/parity/dump.js` and the CLI on every folder in `fixtures/`, diffs the JSON, exits 1 on any difference
- [ ] Test: `python -m pytest cli/tests` (loaders: folder, single SKILL.md, zip)
- [ ] `ci.yml` runs `npm run test:parity`

## Data contract
No data changes (reuses PunchCard, Score, CostEstimate from M2; JSON keys identical).

## Files that will be created or modified
- `cli/pluganything.py` — subcommands `convert`, `analyze`, `targets`; loaders
- `cli/tests/test_loaders.py`, `cli/tests/test_convert.py`
- `tests/parity/dump.js` — prints the JS analysis JSON for a folder
- `tests/parity/run.sh` — loop over `fixtures/*`, diff outputs
- `package.json` — `test:parity` script
- `.github/workflows/ci.yml` — add parity step

## Implementation — TDD
Write the failing test → implement → refactor.

## Pre-PR Gate
Apply `CLAUDE.md` §8 (5-axis review). Security checklist mandatory: no.
- [ ] Zip extraction rejects paths with `..` or absolute paths (zip-slip)

## Notes for Claude Code
- Rounding: `int(x + 0.5)`, never `round()`.
- JSON output: `sort_keys=True`, `ensure_ascii=False`; `dump.js` sorts keys the same way so diffs are meaningful.
- Add a second fixture (`fixtures/long-skill/`, a skill over 8000 chars) to cover the overflow path in parity.
