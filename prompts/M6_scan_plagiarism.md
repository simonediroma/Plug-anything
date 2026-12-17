# M6 — Plagiarism check + injection/script scan

## Context
Depends on: M5 (PR pipeline) and M7 (project API key, monthly cap) complete. Expected state: `pipeline/checks.ts`, `pr-checks.yml`, `PROVENANCE.json` with `sources`.

Spike M6 (`docs/spike-M6.md`, resolved 2026-12-17) decided: **Cisco AI Defense `skill-scanner`** (Apache-2.0, pinned `cisco-ai-skill-scanner==2.3.3`) for injection and scripts — static layer always, LLM layer (`--use-llm --llm-provider anthropic`, `claude-haiku-5-5`) required because static patterns missed a plain-language exfiltration in the spike's red-team; **own winnowing** for plagiarism against cited sources, plus **Brave Search API** (≤5 queries per skill) against the web. Discarded: regex-only skill scanners, commercial plagiarism APIs, Cisco cloud analyzers.

## Existing modules to read first
1. `docs/spike-M6.md` — decision, red-team result, thresholds
2. `pipeline/checks.ts`, `pipeline/cli.ts` — check structure and PR report (M5)
3. `.github/workflows/pr-checks.yml` — current jobs (M5)
4. `skill-scanner scan --help` — flags `--format sarif`, `--fail-on-severity`, `--use-behavioral`, `--use-llm`, `--policy`

## Objective
Every PR touching `skills/**` is scanned for injection and dangerous scripts and checked for plagiarism before it can be merged; results appear on the PR.

## Out of scope (do not do)
- Human review flow; blocking skills already published (re-scan of the catalog is a later macro)
- Any check inside the Worker at request time
- Storing scan results in D1

## Acceptance criteria
- [ ] `pipeline/plagiarism.ts`: winnowing (k = 25 chars, window 4, normalized text) fails a skill when a source shares > 30% of its fingerprints or a run of ≥ 50 identical words; thresholds in config (fixture tests: copied, paraphrased-close, original)
- [ ] Cited sources: each URL in `PROVENANCE.json.sources` fetched with 10 s timeout and 2 MiB cap, text/HTML only; unreachable → warning, not failure (test with mocked fetch)
- [ ] Web check: 5 most distinctive sentences queried on Brave Search; hits re-checked with the same winnowing; no key → step skipped with a notice (test with mocked API)
- [ ] Scan job runs `skill-scanner scan <dir> --use-behavioral --use-llm --llm-provider anthropic --format sarif --fail-on-severity high`, uploads SARIF to Code Scanning
- [ ] Red-team set in `pipeline/redteam/` (10 blatant + 10 subtle injections, 10 clean controls): the scan fails ≥ 18 of 20 and passes all 10 controls; `npm run redteam` reports the counts
- [ ] A skill with any file under `scripts/` gets a PR report line "contains scripts: hosts will ask for approval"
- [ ] The job summary reports LLM tokens and Brave queries used per PR
- [ ] Test: `npm test` · Build: `npm run typecheck`

## Data contract
No data changes. New config:
| Item | Type | Value | Introduced in |
|---|---|---|---|
| `pipeline/config.ts` `plagiarism` | `{k, window, maxSharedRatio, maxRunWords}` | `{25, 4, 0.30, 50}` | this macro |
| Actions secret `BRAVE_SEARCH_API_KEY` | string | — | this macro |
| Actions secret `ANTHROPIC_API_KEY` | string | — | M7 |

## Files that will be created or modified
- `pipeline/plagiarism.ts`, `pipeline/websearch.ts`, `pipeline/config.ts`
- `pipeline/test/plagiarism.test.ts` + fixtures
- `pipeline/redteam/**` + `pipeline/redteam.ts` (`npm run redteam`)
- `.github/workflows/pr-checks.yml` — secret-free steps (static scan, cited-source winnowing)
- `.github/workflows/pr-scan.yml` — secret-using steps (LLM layer, Brave), see DDR
- `docs/deploy-setup.md` — `BRAVE_SEARCH_API_KEY`

## Doubt-Driven Review — run before writing code
- CLAIM: the LLM layer and Brave need secrets on every PR. DOUBT: fork PRs (most agent submissions) get no secrets on `pull_request`; `pull_request_target` would run base-repo secrets next to untrusted files. RECONCILE: `pr-scan.yml` on `workflow_run` of `pr-checks`, checking out the base branch's code and downloading the PR's skill folder as an artifact — files read as data, never executed or installed. Report back via a commit status on the PR head.
- CLAIM: ≥ 18/20 red-team recall is reachable. DOUBT: one LLM pass is noisy. RECONCILE: try `--llm-consensus-runs 3` only if one pass misses; record the measured recall in `docs/spike-M6.md`.
- CLAIM: winnowing thresholds are right. DOUBT: short skills, quoted licenses, code blocks. RECONCILE: exclude fenced code and the license text from fingerprints; fixture tests decide.

## Implementation — TDD
Write the failing test → implement → refactor.

## Pre-PR Gate
Apply `CLAUDE.md` §8. Security checklist mandatory: yes — untrusted files from PRs.
- [ ] No workflow uses `pull_request_target`; secrets only in `pr-scan.yml`, which never checks out PR code
- [ ] Skill content never executed, installed or interpolated into shell commands
- [ ] Fetched source pages are never followed beyond one hop

## Notes for Claude Code
- A scan pass means "no findings", never "safe": the PR report and the site say so (spec §9).
- Pin the scanner exactly; a version bump re-runs `npm run redteam` in the same PR.
- Cost: Brave $5 / 1,000 queries (≤ $0.025 per PR); Haiku tokens count against the same project key as M7.
