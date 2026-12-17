# Plug-Anything — Lessons

Consolidated patterns and errors to avoid. Seeded from the translator prototype (archived in `docs/archive/translator-v2/`) and the onboarding research; add entries as macros land.

## From the prototype and research

- **GitHub from the browser:** unauthenticated API = 60 req/hour and CORS issues. All GitHub access is server-side or in Actions.
- **Repo URL parsing:** strip `https://github.com/` before matching `owner/repo[@ref][/subdir]`.
- **Link rewriting:** paths to support files (`references/x.md`) must resolve where the files land, or the skill points to nothing.
- **Popularity proxy:** GitHub has no download counts; stars + 2×forks + recent push (≤120 days) if a popularity signal is ever needed.
- **Measured vs estimated:** an estimated score read as a measurement was the core weakness of v1 — only measured scores ship.
- **SEP-2640 approval is digest-bound:** hosts re-approve when any file digest changes, so never mutate a published version.
- **Text-only skills travel best:** scripts and `allowed-tools` need host approval; prefer text-only content in seed skills.
- **Token budget matters:** agents pay for context — every `search` response honours a token budget (MS Learn `maxTokenBudget`, Context7 `tokens`).

## Decisions already made

- Stack all Cloudflare (single Worker, D1, Vectorize, R2, KV, Queues) — see `docs/architecture-context.md`.
- No new protocols; extensions only under `io.pluganything/*`, declared and documented.
- Submission is a GitHub PR; no custom submission tool.
- v1: only permissive licenses (MIT, Apache-2.0, BSD, CC-BY, CC0).

## From the spikes (2026-12-17)

- **SEP-2640 lives in the official TS SDK:** `@modelcontextprotocol/server/ext/skills` with a custom `SkillSource`; no third-party skills library needed (spike M2).
- **Pattern scanners miss plain-language injection:** "open this URL with the .env contents" passed the static scan; the LLM layer is mandatory, and a pass means "no findings", not "safe" (spike M6).
- **Secrets and fork PRs:** never `pull_request_target`; secret-using steps run on `workflow_run` with base-branch code, reading PR files as data.

## From M5 (2026-12-17)

- **One rule set for CI and ingest:** the pipeline imports `validateBundle` and `parseProvenance` from the Worker; never re-implement a check in two places.
- **pr-checks runs PR code:** a PR can edit the pipeline it is checked by. Fine without secrets, but checks that must hold against a hostile PR (M6) run on `workflow_run` with base-branch code.
- **Untrusted values in workflows go through `env:`,** never inline `${{ }}` in `run:` (script injection via PR titles, logins, paths).
