# M20 — Contributor keys for Google (Gemini) and NVIDIA

## Context
From CR-8 Part C (`docs/change-requests.md`), written back to `project-spec.md` v4.0: §3 "test costs" lists the providers Anthropic, OpenAI, Google, OpenRouter and NVIDIA, and §9 covers "User API keys". It was frozen on 2026-12-21.

This macro depends on:
- M8 (BYOK) and CR-3 (keys bound to the GitHub numeric id);
- M16 (BYOK takes the first reference model's job and is recorded under its own model);
- M19 (the `nvidia` provider and the `BYOK_PROVIDERS` constant).

On the public hub, commercial models are measured only on a contributor's own key. This macro adds the two missing providers.

## Existing modules to read first
1. `worker/src/lib/llm.ts`: `BYOK_PROVIDERS`, `checkKey`, `defaultModel`, `supportedModels` and `PRICES`.
2. `worker/src/keys/{store,routes,settings-page}.ts`: saving, the key check on save, rate limits and the settings form.
3. `migrations/0005_contributor_keys_github_id.sql`, where the `provider` CHECK lists three providers.
4. `worker/src/tests/consumer.ts`, for the BYOK key choice and its preference order.
5. `docs/lessons.md`, the M8 and CR-3 entries: AAD `id:provider`, and never logging a key.

## Objective
A signed-in contributor can save a Google AI (Gemini) key or an NVIDIA key. The key is checked on save, stored AES-GCM encrypted under the GitHub id, and used for that contributor's test runs, recorded under the model it actually ran.

## Out of scope (do not do)
- Changing the encryption, the AAD format or the session (CR-3: key-encryption changes need a dedicated review).
- Adding Google to the public reference set (CR-8: we never pay for commercial models).
- Company instances (M22–M25).

## Acceptance criteria
- [ ] A new migration rebuilds `contributor_keys` with `provider IN ('openai', 'anthropic', 'openrouter', 'google', 'nvidia')`.
  - Every existing row is copied unchanged: ciphertext, IV, `github_id`, model.
  - Test on a seeded database.
- [ ] `google` is a provider in `lib/llm.ts`.
  - Calls use the Gemini API `generateContent`, with the key sent in the `x-goog-api-key` header and never in the URL.
  - Tools are passed in Gemini's function-calling shape.
  - Tokens come from `usageMetadata`.
  - Each model gets a price, and at least one Gemini model is priced.
  - Tests use a faked `fetch`.
- [ ] `checkKey` accepts a Google key with one `GET /v1beta/models` and an NVIDIA key with one `GET /v1/models`, with the same rate limit as M8 (10 checks per minute per account).
  - An invalid key returns 400, and the provider's body is never echoed back.
  - Tests cover both.
- [ ] Both providers appear in the settings page form and in the BYOK preference order (anthropic → openrouter → openai → google → nvidia).
  - A run on a contributor's Google or NVIDIA key is recorded under `google:<model>` or `nvidia:<model>`.
  - Test: `worker/test/tests.test.ts`.
- [ ] `docs/site/contribute.md` lists the five providers and the models that are priced.
  - Test: `npm test` · Build: `npm run typecheck`

## Data contract

| Entity.field | Type | Required | Constraints / validation | Introduced in |
|---|---|---|---|---|
| `contributor_keys.provider` | `TEXT` | yes | `CHECK IN ('openai','anthropic','openrouter','google','nvidia')` | this macro (was M8 / CR-3) |
| `BYOK_PROVIDERS` | `readonly ["anthropic","openai","openrouter","google","nvidia"]` | — | the order is the run preference | M19, extended here |

Use the next free migration number when you open the PR. M23 also adds a migration.

## Files that will be created or modified
- `migrations/0008_contributor_keys_providers.sql`: table rebuild with the new CHECK
- `worker/src/lib/llm.ts`: `google` provider, `checkKey` for google and nvidia, prices
- `worker/src/keys/store.ts`, `worker/src/keys/settings-page.ts`
- `worker/src/tests/consumer.ts`: BYOK preference order
- `docs/site/contribute.md`
- `worker/test/keys.test.ts`, `worker/test/llm.test.ts`, `worker/test/migrations.test.ts`

## Doubt-Driven Review — run before writing code
Apply `CLAUDE.md` §6. This macro is HIGH: it handles secrets and a table rebuild.
- Table rebuild. Default: `CREATE new` → `INSERT … SELECT` → `DROP` → `RENAME` inside one migration, keeping the primary key `(github_id, provider)`.
  - DOUBT: does D1 apply the migration atomically? Test it on a copy that holds rows, and check the row count before and after.
- Gemini key in the header. Default: `x-goog-api-key`.
  - DOUBT: a key in a query string leaks into logs and errors. Never build a URL that contains it.
- Preference order. Default: put the new providers last, so existing contributors keep their current runs.

## Implementation — TDD
Write the failing test, implement, then refactor. Start with the migration test and `checkKey`.

## API Contract
- `POST /contribute/keys`: requires a signed-in contributor; success is 303 to `/contribute/keys`.
  - Form fields: `provider=google|nvidia|…`, `key=<string>`, `model=<optional>`.
  - Errors: `400` for an unknown provider, an invalid key or an unpriced model; `403` when Origin or Sec-Fetch-Site fails; `429` for the rate limit.
  - An empty `model` means the provider's default; a provider without a default gets 400.
- The existing endpoints are otherwise unchanged. Add no new fields.

## Pre-PR Gate
Apply `CLAUDE.md` §8, using the frontend version of the 5-axis review for the settings form.
The security checklist in `CLAUDE.md` §8 is mandatory: the settings form accepts user input.
Checks specific to this macro:
- [ ] No Google or NVIDIA key appears in logs, errors, the URL or the HTML.
- [ ] Rows that existed before the migration still decrypt (AAD `id:provider` is unchanged).

## Notes for Claude Code
- Keys are bound to the GitHub numeric id and never to the login (CR-3).
- Every LLM call is metered. Estimates are computed only for project-key runs (lesson M14).
