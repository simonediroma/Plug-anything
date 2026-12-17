# Spike M4 — Automatic test method

**Kind:** INVESTIGATION
**Status:** RESOLVED
**Resolution date:** 2026-12-09
**Unblocked macro:** M4 — Test method: tasks, runs, grading, measured score, real cost (+ CLI `test` subcommand)

---

## Spike question

How do we measure, automatically and cheaply, how well a punch card makes a non-native LLM able to do what the Claude skill does? Which test prompts, which judge, which criteria map to a 0-100 score, and what does it cost per component × target?

---

## Decision made

Adopt the evaluation pattern of Anthropic's `skill-creator` (evals + assertions + grader + with/without baseline), automated end to end:

1. **Tasks.** If the repo ships `evals/evals.json` (skill-creator format), use it. Otherwise generate **3 tasks per component** with a cheap generator model from the SKILL.md (description + body), each with 3-5 **objectively checkable assertions**. Cache by hash of the component text: tasks are generated once and reused for every target and re-test.
2. **Runs.** For each task: run the target's `testModel` **with** the punch card as system prompt and **without** it (baseline). One run each in production.
3. **Grading.** A judge model checks each assertion against the output and returns `{text, passed, evidence}` (skill-creator `grading.json` shape). Deterministic checks (format, length, required sections) are done in code before calling the judge.
4. **Score.** `score = roundHalfUp(100 × passRateWithCard)`; the report also stores the baseline pass rate and the **delta** (uplift). Confidence from the spec thresholds (≥ 85 / 60-84 / < 60). Fidelity class stays the static one from M2.
5. **Cost.** Real cost = sum of `usage` tokens returned by each API × the target's pricing (generator + runs + judge). Stored per run.
6. **Contract** unchanged: `runTest({component, target, punchCard, apiKey, fetch})` in `core/testing/run-test.js`, with `fetch` injected so it runs in the Worker and is mockable.

**Discarded alternatives:** pairwise comparison with Claude running the original skill (doubles cost, needs an Anthropic key for every test); human rating (doesn't scale, not automatic).

---

## Technical constraints discovered

- Dynamic components (subagents, MCP, hooks, commands that run scripts) cannot be exercised in a plain chat completion: they are tested only on their textual behaviour and the run carries the warning `dynamic-not-tested`.
- Consumer apps (ChatGPT, Muse, Dots) are tested through the same model family via API (see spike M2b): every measured score of an app target carries `approximatesApp: true`.
- Judge bias: the judge must not be the same model as the target under test; default judge = a small OpenAI model, configurable.
- Stability and real cost **cannot be measured without API keys from this environment**: they are measured inside M4 (calibration criterion below), not assumed.
- Order of magnitude (to verify in calibration): 3 tasks × (2 runs + 1 judge) ≈ 9 calls per component × target, ≈ 15-25k tokens → a few US cents with small models.

---

## Relevant files and patterns found

| File / module | What it contains useful for M4 |
|---------------|----------------------------------|
| https://github.com/anthropics/skills/blob/main/skills/skill-creator/SKILL.md | evals.json format, grading.json fields, with/without baseline, benchmark mean ± stddev |
| `core/analyze.js` (M2) | `roundHalfUp`, `confidenceOf`, `fidelityClass`, `estimateCost` (constants to update after calibration) |
| `targets/*.json` (M1, M2b) | `pricing`, `testModel` |
| `prototype/` | 18 cdp skills used for the first estimates — calibration set |

---

## New acceptance criteria (if emerged)

- [ ] Calibration script `scripts/calibrate.js` runs 5 skills of the cdp repo × 2 targets × 3 repetitions and writes `docs/calibration.md` with mean, stddev and real cost per component × target
- [ ] Stddev of the score across repetitions ≤ 5 points on the calibration set, or the macro stops and reports
- [ ] `estimateCost` constants in `core/analyze.js` and `cli/` updated from the measured cost (parity green)
- [ ] CLI `python cli/pluganything.py test <input> -t <target>` runs `runTest` logic with the user's keys from env (`OPENAI_API_KEY`, `META_API_KEY`, `OPENROUTER_API_KEY`)

---

## Impact on other macros

- M2: `estimateCost` constants replaced after calibration (`runs` = 3 tasks × 3 calls).
- M8: one queue job per component × target (3 tasks inside the job); report includes baseline and delta; scores of app targets flagged `approximatesApp`.
- M7 spike d2 and M9 spike d1: prices and free cost cap can be set from `docs/calibration.md`.
- M3: parity extended to the CLI `test` subcommand's non-network parts (task hashing, scoring).
