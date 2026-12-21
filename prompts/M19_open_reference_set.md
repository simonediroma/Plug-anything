# M19 — NVIDIA provider and the open-weight reference set

## Context
From CR-8 (`docs/change-requests.md`), written back to `project-spec.md` v4.0 (§3 "scores per model", "test costs"; §9 "Reference-set providers (CR-8)"; §10 "Per-model coverage", "Test cost and provider terms"; frozen 2026-12-21). Depends on M16 (merged): `REFERENCE_MODELS` config, `skill_scores`, one job per model, cap per run. The public hub stops paying for commercial models: its reference set becomes two open-weight models from different families, called through NVIDIA's OpenAI-compatible API, with OpenRouter as fallback.

## Existing modules to read first
1. `worker/src/lib/llm.ts`: `PROVIDERS`, `PRICES`, `callLlm`/`callLlmTools`, `checkKey`, cost and tokens.
2. `worker/src/tests/models.ts` (`referenceModels()`), `consumer.ts` (one job per model, cap, project keys per provider, retry).
3. `worker/src/catalog/scores.ts`: `scoreCells` and `scoreLine`, the one display helper used everywhere.
4. `wrangler.toml` `[vars]` and `[secrets]`, `docs/deploy-setup.md` → "Scores per model".
5. `docs/lessons.md` → M7, M14, M16 entries (metering, estimates only for project runs, `provider:model` refs).

## Objective
Add `nvidia` as a project-key provider and make the public reference set two open-weight models served by it. Fall back to the same models on OpenRouter when NVIDIA refuses or is unavailable. Every call stays metered and declared.

## Out of scope (do not do)
- Contributor keys for `nvidia` or Google: the BYOK provider list and the `contributor_keys` CHECK are untouched (M20).
- The local test client (M21) and company instances (M22–M25).
- The LLM pass of the PR scan (`pipeline/scan.ts`), which still uses Claude Haiku 5.5: it is not the reference set.
- Deleting or relabelling existing Haiku and GPT-5 mini scores: they stay, each with its model (M16 keeps scores per version).

## Acceptance criteria
- [ ] `nvidia` is a project provider in `lib/llm.ts`.
  - Calls go to `https://integrate.api.nvidia.com/v1/chat/completions` (tools: the same OpenAI shape) with the `NVIDIA_API_KEY` secret.
  - Tokens and cost are returned like the other providers.
  - The BYOK list is a separate constant that still holds only the three M8 providers.

  Tests: `worker/test/llm.test.ts` with `fetch` faked.
- [ ] `PRICES` has an entry for each chosen model.
  - A zero price is allowed only for a model on a free tier, together with a `freeTier: true` flag. `scoreLine`/`scoreCells` then show "free tier" next to the cost.
  - A model with no entry is still rejected (test).
- [ ] Fallback. A run whose NVIDIA call ends with 401, 403, 404 or 429 (after one metered retry for 429), or that has no `NVIDIA_API_KEY`, runs on the OpenRouter ref configured in `REFERENCE_FALLBACKS`, for example `nvidia:<model>=openrouter:<model>`.
  - The score is recorded under the ref that actually answered, and its reason is saved on `test_runs.reason`.
  - With no fallback configured, the run fails with the reason, as M16 does today.

  Tests in `worker/test/models.test.ts`.
- [ ] `wrangler.toml` sets the public `REFERENCE_MODELS` to two `nvidia:` refs from different model families, and `REFERENCE_FALLBACKS` to their OpenRouter equivalents.
  - Both models are chosen from the current NVIDIA and OpenRouter catalogs (listed with `GET /v1/models` on each).
  - The two refs and the date they were checked are written in the PR description and in `docs/deploy-setup.md`.
- [ ] `docs/deploy-setup.md` and `docs/site/contribute.md` describe:
  - the open-weight reference set;
  - the `NVIDIA_API_KEY` and `OPENROUTER_API_KEY` secrets;
  - the fallback;
  - the owner step below.

  Test: `npm test` · Build: `npm run typecheck`

## Data contract
No schema change. `skill_scores.model` and `test_runs.model` already hold `provider:model` strings (M16). New config:

| Entity.field | Type | Required | Constraints / validation | Introduced in |
|---|---|---|---|---|
| `env.REFERENCE_FALLBACKS` | `string` (`ref=ref,…`) | no | each side a valid priced `provider:model`; invalid pairs dropped with a log line | this macro |
| `env.NVIDIA_API_KEY` | secret | no | never logged; optional (not in `[secrets] required`) | this macro |
| `Price.freeTier` | `boolean?` | no | only with input = output = 0 | this macro |

## Files that will be created or modified
- `worker/src/lib/llm.ts`: the `nvidia` provider, `BYOK_PROVIDERS`, `freeTier`
- `worker/src/tests/models.ts`: parsing of `REFERENCE_FALLBACKS`
- `worker/src/tests/consumer.ts`: fallback on NVIDIA refusal, reason recorded
- `worker/src/keys/store.ts`: uses `BYOK_PROVIDERS` instead of `PROVIDERS`
- `worker/src/catalog/scores.ts`: "free tier" label
- `wrangler.toml`, `docs/deploy-setup.md`, `docs/site/contribute.md`
- `worker/test/llm.test.ts`, `worker/test/models.test.ts`, `worker/test/tests.test.ts`

## Doubt-Driven Review — run before writing code
Apply `CLAUDE.md` §6 (HIGH: a new paid provider, a new secret, and third-party terms).
- Fallback scope. Default: fall back only on refusal or unavailability (401/403/404/429, missing key), never on a 5xx after the response started, so that a half-run is never mixed across providers. Doubt: does an OpenRouter run measure "the same model"? It is recorded under its own ref, never merged.
- Free-tier price 0. Default: allowed, with `freeTier`. Doubt: a free run escapes the cap, and the rate limits are unpublished. Keep the queue serial (`max_concurrency = 1`) and add no parallelism.
- Model naming. Default: refs exactly as each provider names them (`nvidia:meta/llama-…`), with no alias table. Doubt: the same model has two names, so two refs and two score rows. That is accepted and declared.

## Implementation — TDD
Write the failing test → implement → refactor. Start with provider selection and fallback.

## Pre-PR Gate
Apply `CLAUDE.md` §8 (5-axis review).
Security checklist (`CLAUDE.md` §8) mandatory: yes. There is a new secret, and provider responses are untrusted.
Checks specific to this macro:
- [ ] Neither the NVIDIA nor the OpenRouter key appears in logs, errors or `test_runs.reason`.
- [ ] Saving a contributor key for `nvidia` is still refused (400) until M20.

## Notes for Claude Code
- **Owner step after merge, before any production re-test:**
  1. read NVIDIA's current API terms (trial "for testing and evaluation");
  2. confirm the two models;
  3. set `NVIDIA_API_KEY` and `OPENROUTER_API_KEY` with `wrangler secret put`;
  4. run Re-test on the 3 embodied skills.

  Record this step in `CLAUDE_MEMORY.md`.
- Do not change `skill_scores` rows or `status` logic. "Verified" still means at least one text score on any model.
