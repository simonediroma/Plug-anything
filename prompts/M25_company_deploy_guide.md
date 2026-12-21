# M25 — Company deploy guide

## Context
From CR-9 (`docs/change-requests.md`), written back to `project-spec.md` v4.0 and frozen 2026-12-21. The relevant parts of the spec:
- §3 objective 4: self-hosted only;
- §7 "Company instance (CR-9): self-hosted deployment with a setup guide";
- §9 MIT code;
- §10 the stop criterion counts a company only if it reports itself.

Depends on M22 (instance mode), M23 (agent tokens) and M24 (listed servers). This is the macro that makes a company instance installable by someone who is not us.

## Existing modules to read first
1. `docs/deploy-setup.md`: the public deploy, plus the "Company instance" sections added by M22–M24.
2. `wrangler.toml`, `.github/workflows/{deploy,ingest,pr-checks,pr-scan}.yml`: what a fork has to configure.
3. `docs/site/*.md` and `DOCS` in `worker/src/site/docs.ts`: how a site docs page is added.
4. `docs/lessons.md`, M12 entries: deploy from Actions, `[secrets] required` blocks deploys, `GITHUB_` secret names.

## Objective
A company can fork the repo and deploy its own instance by following one guide. It configures:
- its Cloudflare account and Access;
- its reference models and keys;
- its private skills and its listed MCP servers;
- its first agent tokens.

A public docs page explains what a company instance is.

## Out of scope (do not do)
- Hosting instances for companies, multi-tenancy, or any usage telemetry sent to us (CR-9 decisions).
- New features in the Worker. Only config templates, docs and workflow inputs that a fork needs.

## Acceptance criteria
- [ ] `docs/company-instance.md` gives the steps in order, each with its exact command:
  1. fork;
  2. create the Cloudflare resources (D1, R2, KV, Vectorize with its metadata indexes, Queues);
  3. create the Access application and the service tokens;
  4. set the vars (`INSTANCE_MODE=company`, `ACCESS_*`, `APP_URL`, `REFERENCE_MODELS`, `TEST_MONTHLY_CAP_USD`) and the secrets;
  5. apply the migrations;
  6. run the first deploy and ingest;
  7. issue the first agent token;
  8. connect an agent;
  9. roll back.
- [ ] `wrangler.company.example.toml` lists every binding and var a company instance needs, with placeholders and no real ids.
  - A test checks that it declares the same bindings as `wrangler.toml`, so the two cannot drift: `worker/test/company-config.test.ts`.
- [ ] `deploy.yml` reads the config file name and `APP_URL` from repository variables, so a fork deploys without editing the workflow.
  - The public deploy keeps today's values when the variables are unset.
  - Check: the workflow change is covered by `actionlint` in `pr-checks`, or by a manual run on the public repo that shows no change.
- [ ] A public docs page `docs/site/company.md` ("Run Plug-Anything for your company") is listed in `DOCS` and linked from `/llms.txt`. It describes:
  - what an instance gives: shared skills and MCP servers, scores on your own models;
  - that the code is MIT and each skill keeps its own license;
  - that a company that wants to be counted reports itself (stop criterion);
  - a link to the guide.

  The existing docs sync tests pass.
- [ ] Test: `npm test` · Build: `npm run typecheck`

## Data contract
No data changes.

## Files that will be created or modified
- `docs/company-instance.md`
- `wrangler.company.example.toml`
- `.github/workflows/deploy.yml`: config file and `APP_URL` from repository variables
- `docs/site/company.md`
- `worker/src/site/docs.ts`: `DOCS` entry
- `worker/test/company-config.test.ts`
- `README.md`: one line linking the guide

## Implementation — TDD
Write the failing config-drift test first, then the guide and templates.

## Pre-PR Gate
Apply `CLAUDE.md` §8 (5-axis review).
Security checklist (`CLAUDE.md` §8) mandatory: no. There are no new endpoints. The workflow change still follows lesson M5: untrusted values go through `env:`.
Checks specific to this macro:
- [ ] No real account id, token or secret appears in the templates or the guide.
- [ ] The public deploy behaves exactly as before when the new repository variables are unset.

## Notes for Claude Code
- Write the guide for someone who has never seen this repo. Every step must be verifiable, for example "`curl -H 'Cf-Access-…' https://<host>/health` returns ok".
- Owner step after merge: try the guide once on a separate Cloudflare account or zone, and record what fails in `docs/lessons.md`.
