# M22 — Company instance mode: authentication on every route

## Context
From CR-9 (`docs/change-requests.md`), written back to `project-spec.md` v4.0 on 2026-12-21, when the spec was frozen. The relevant sections:
- §3 objective 4 "runs as a company instance";
- §9 "Company instance (CR-9)";
- §10 "Company instances".

Depends on the existing Worker: router, site, hub, admin. It is independent of M19–M21. The same code must run as the open public hub, unchanged, and as a self-hosted company instance where every route requires the company's identity.

## Existing modules to read first
1. `worker/src/index.ts` and `worker/src/lib/router.ts`: route table, central error format, per-module `routes`.
2. `worker/src/admin/routes.ts` (Basic auth) and `worker/src/keys/oauth.ts` (sessions, CSRF checks): existing auth patterns.
3. `worker/src/site/routes.ts`: `robots.txt`, sitemap, caching (edge cache keyed by catalog version).
4. `wrangler.toml` `[vars]`, `docs/deploy-setup.md`.

## Objective
Add an `INSTANCE_MODE` setting:
- `public` is the default and changes nothing;
- `company` requires a valid Cloudflare Access JWT on every request, before routing, and makes the site private: `noindex`, `robots.txt` disallows everything, no shared edge cache.

## Out of scope (do not do)
- Per-agent tokens on `/mcp` (M23). In this macro, agents reach an instance through Access service tokens.
- Listing company MCP servers (M24) and the company deploy guide (M25).
- Any change to the public hub's behaviour: every existing test must pass unchanged with `INSTANCE_MODE` unset.

## Acceptance criteria
- [ ] With `INSTANCE_MODE=company`, a request without a valid `Cf-Access-Jwt-Assertion` gets `401 { "error": { "code": "unauthorized", "message" } }` from the central router on every route, `/health` included. The only exception is the queue consumer, which has no HTTP route. Tests: `worker/test/instance.test.ts`.
- [ ] The JWT is checked as follows:
  - RS256 signature against the team's public keys at `https://<ACCESS_TEAM_DOMAIN>/cdn-cgi/access/certs`, cached in KV for at most 1 h;
  - `aud` must contain `ACCESS_AUD`;
  - `exp` and `nbf` must hold;
  - `iss` must be the team domain.

  A missing config in company mode fails closed: every request answers 500 `instance_misconfigured`.

  Tests cover: a valid token, an expired one, a wrong `aud`, a wrong signature, a missing certificate, and missing config.
- [ ] In company mode the site is private:
  - every HTML and Markdown response carries `X-Robots-Tag: noindex` and `Cache-Control: private, no-store`;
  - `robots.txt` answers `Disallow: /`;
  - `sitemap.xml` and `llms.txt` answer 404;
  - `caches.default` is never used.

  Tests.
- [ ] With `INSTANCE_MODE` unset or `public`, nothing changes: the full existing suite passes untouched, and one test checks that `/mcp` is still open without any header.
- [ ] `docs/deploy-setup.md` gets the section "Company instance", listing:
  - `INSTANCE_MODE`, `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`;
  - that the Access application must cover the whole hostname.

  Test: `npm test` · Build: `npm run typecheck`

## Data contract
No D1 changes. New config:

| Entity.field | Type | Required | Constraints / validation | Introduced in |
|---|---|---|---|---|
| `env.INSTANCE_MODE` | `"public" \| "company"` | no | unset or any other value = `public`, with a log line for unknown values | this macro |
| `env.ACCESS_TEAM_DOMAIN` | `string` | in company mode | hostname, `https` only | this macro |
| `env.ACCESS_AUD` | `string` | in company mode | non-empty | this macro |
| `AccessIdentity` | `{ sub: string, email?: string, serviceToken: boolean }` | — | from verified claims only; passed to handlers for M23 logging | this macro |

## Files that will be created or modified
- `worker/src/lib/access.ts`: JWT verification with the KV certificate cache
- `worker/src/index.ts`: the gate runs before `handle()`
- `worker/src/lib/router.ts`: passes `AccessIdentity` to handlers
- `worker/src/site/routes.ts`: private mode
- `wrangler.toml`: `INSTANCE_MODE` stays unset for the public hub
- `docs/deploy-setup.md`
- `worker/test/instance.test.ts`

## Doubt-Driven Review — run before writing code
Apply `CLAUDE.md` §6. This macro is HIGH: it is authentication and touches shared router code, which raises its risk.
- Gate placement: before `handle()`, in `index.ts`, so that no route can forget it.
  - DOUBT: a route added later bypasses a per-route check. A global gate avoids that.
- Fail closed: a company-mode request with config missing answers 500 on every request.
  - DOUBT: failing open would expose private skills (§10 risk). Never fail open.
- Certificate cache: KV, TTL 1 h, refetched once on an unknown `kid`.
  - DOUBT: key rotation. Refetching on an unknown `kid` handles it; refetch at most once a minute.

## Implementation — TDD
Write the failing test → implement → refactor. Start with the JWT verifier, using test keys generated with `crypto.subtle`.

## Pre-PR Gate
Apply `CLAUDE.md` §8 (5-axis review).
Security checklist (`CLAUDE.md` §8) mandatory: yes. This macro is authentication on every endpoint.
Checks specific to this macro:
- [ ] No route answers 2xx in company mode without a verified JWT. Test every route in the route table.
- [ ] Error bodies never echo the JWT or its claims.
- [ ] No public edge-cache entry can be served to an instance request.

## Notes for Claude Code
- Use only an existing standard: the Cloudflare Access JWT. No custom auth protocol.
- The Basic auth on `/admin/stats` stays in front of the Access check.
