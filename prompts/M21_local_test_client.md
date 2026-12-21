# M21 — Local test client (Python)

## Context
From CR-8 Part D (`docs/change-requests.md`), written back to `project-spec.md` v4.0: §3 "local test client (CR-8)" and §9 "Reference-set providers (CR-8)", frozen 2026-12-21. Owner decisions: option D1 (results stay local), `client/` in this repo, published on PyPI.

Depends on:
- M2: the per-skill SEP-2640 servers, which serve manifests with digests;
- M16: task origins and the test method.

The client lets anyone try a skill on the model they use, with their own keys, without an account.

## Existing modules to read first
1. `worker/src/skills/source.ts` and `docs/site/connect.md`: per-skill MCP `skills/get` and `resources/read`, manifest `{uri, digest, size}`.
2. `worker/src/tests/{plan,run,judge,skill-use,context}.ts`: the method to mirror (tasks from `evals/evals.json`, with and without the skill, assertions, judge with one retry, skill-use check, context = SKILL.md plus linked references up to 64 KiB).
3. `docs/lessons.md`:
   - M3: stateless MCP answers over SSE, read the `data:` line;
   - M7 and M14: metering, judge retry, unstable generated tests;
   - M16: task origin labels.

## Objective
Add a command-line Python app, `pluganything-client`. It downloads a skill version from a Plug-Anything hub, checks every file digest, and runs the with/without test on the models the user names, with keys read from the user's environment. It prints the result with the model, tasks, task origin, skill use and token cost. Nothing is sent to the hub.

## Out of scope (do not do)
- Sending results anywhere, or any "self-reported" score: option D1 only. The hub never shows local results.
- Benchmark suites (M17): read `suite` items only once M17 exists. Until then, tasks are `author` (from `evals/evals.json`) or `generated-from-skill`.
- Changes to the Worker's test runner: the client mirrors the method, it does not share code.

## Acceptance criteria
- [ ] `pluganything-client test <skill-id> --model <provider:model> [--model …] [--hub URL]`:
  - reads the manifest from `<hub>/s/<id>/mcp`;
  - downloads every file;
  - refuses to run (exit 2) on any digest or size mismatch, or on a skill over the SEP-2640 limits.

  Tests: `client/tests/test_fetch.py`, against a faked hub.
- [ ] Providers `anthropic`, `openai`, `google`, `openrouter` and `nvidia` are called over HTTPS with keys from `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY` and `NVIDIA_API_KEY` only. A missing key skips that model with a message. Tests: `client/tests/test_providers.py`, with HTTP faked.
- [ ] The run mirrors the Worker method:
  - tasks from `evals/evals.json`, or 3 generated from the skill and labelled as such;
  - one run with and one without the skill;
  - an assertion judge, with one retry on an invalid reply;
  - a skill-use check that never changes the score.

  The output gives, for each model: with / without, tasks and their origin, skill use, and tokens with / without. Tests: `client/tests/test_run.py`.
- [ ] Skill content is untrusted. It goes into prompts only inside the same framing the Worker uses, and it is never executed or written outside a temporary directory. `--json <file>` writes the result locally, and no network call goes anywhere but the hub and the chosen providers. Tests check the outbound hosts.
- [ ] `client/` ships with:
  - `pyproject.toml`: package `pluganything-client`, Python ≥ 3.11, httpx, no MCP SDK;
  - a README;
  - a pytest job in `.github/workflows/pr-checks.yml`;
  - `.github/workflows/client-release.yml`, publishing to PyPI with trusted publishing on a `client-v*` tag.

  Tests and build:
  - Test: `cd client && python -m pytest`
  - Build: `cd client && python -m build`

## Data contract
No data changes on the hub. Local result JSON, one object per model:
`{ model, taskOrigin, tasks, scoreWith, scoreWithout, skillUse, tokensWith, tokensWithout, measuredAt, hub, skillId, versionDigest }`.

## Files that will be created or modified
- `client/pyproject.toml`
- `client/README.md`
- `client/src/pluganything_client/cli.py`: argument parsing and output
- `client/src/pluganything_client/hub.py`: JSON-RPC over HTTP, SSE `data:` parsing, digest checks
- `client/src/pluganything_client/providers.py`: the five providers
- `client/src/pluganything_client/method.py`: plan, runs, judge, skill-use check
- `client/tests/test_fetch.py`, `client/tests/test_providers.py`, `client/tests/test_run.py`
- `.github/workflows/pr-checks.yml`: client job
- `.github/workflows/client-release.yml`
- `docs/site/connect.md`: section "Test a skill on your model, locally"

## Implementation — TDD
Write the failing test → implement → refactor. Start with digest verification.

## Pre-PR Gate
Apply `CLAUDE.md` §8 (5-axis review).
Security checklist (`CLAUDE.md` §8) mandatory: yes. The client accepts user input and downloads untrusted content.
Checks specific to this macro:
- [ ] Keys are never printed, logged, written to `--json`, or passed on the command line.
- [ ] File paths from the manifest are confined to the temporary directory: reject `..`, absolute paths and symlinks.
- [ ] Untrusted workflow values go through `env:` in the release workflow (lesson M5), and nothing in it runs code from PRs.

## Notes for Claude Code
- Owner steps after merge:
  - create the PyPI project and configure trusted publishing for `client-release.yml`;
  - push the first `client-v0.1.0` tag.
- The method lives in two languages: add a lesson stating that a change to the Worker's judge or plan prompts must be mirrored in `client/` (CR-8 risk).
