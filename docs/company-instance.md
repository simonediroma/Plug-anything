# Company instance — deploy guide

This guide takes a company from a copy of this repository to a private Plug-Anything instance with its first agent connected. Every step has the command to run and a check that it worked. What an instance is, in short: [`docs/site/company.md`](site/company.md).

Placeholders used below — replace them everywhere:

| Placeholder | Example | What it is |
|---|---|---|
| `<org>/<repo>` | `acme/agent-skills` | Your private copy of this repository |
| `<host>` | `skills.acme.example` | The hostname the instance answers on, in a zone on your Cloudflare account |
| `<team>` | `acme` | Your Cloudflare Zero Trust team name (`<team>.cloudflareaccess.com`) |

Shell variables used by the checks (set them in your terminal as you create each value; never commit them):

```bash
export HOST=<host>
export CI_ID=... CI_SECRET=...          # CI service token (step 3)
export AGENTS_ID=... AGENTS_SECRET=...  # agents' shared service token (step 3)
export AGENT_TOKEN=pa_agt_...           # first agent token (step 7)
```

The code is MIT. Each skill keeps the license in its own `SKILL.md`. The instance is self-hosted: it sends no data to the Plug-Anything project.

## Before you start

- A Cloudflare account on the **Workers Paid** plan (Queues need it), with Zero Trust enabled (the free plan is enough for Access) and a zone for `<host>`.
- A GitHub organization or account for the private repository.
- An API key for at least one test provider (Anthropic by default, see step 4).
- Node 22 and `npx -y npm@11` locally (npm 10.9 fails to resolve the tree).

## 1. Copy the repository

A fork of a public repository is public on GitHub, and your skills are private. Make a **private copy** instead:

1. Create an empty private repository `<org>/<repo>` on GitHub (no README).
2. Mirror this repository into it:

```bash
git clone --bare https://github.com/simonediroma/plug-anything.git
cd plug-anything.git && git push --mirror https://github.com/<org>/<repo>.git
cd .. && rm -rf plug-anything.git
git clone https://github.com/<org>/<repo>.git && cd <repo>
npx -y npm@11 ci
```

To take later updates: `git remote add upstream https://github.com/simonediroma/plug-anything.git`, then `git fetch upstream && git merge upstream/main`.

Check: `npm test` passes and `npm run typecheck` prints nothing.

## 2. Create the Cloudflare resources

Log in once (`npx wrangler login`) on the account that will run the instance, then:

```bash
npx wrangler d1 create plug-anything
npx wrangler r2 bucket create plug-anything-skill-files
npx wrangler kv namespace create CACHE
npx wrangler queues create test-jobs
npx wrangler vectorize create skills-index --dimensions=768 --metric=cosine
npx wrangler vectorize create-metadata-index skills-index --propertyName=hasEmbodied --type=boolean
npx wrangler vectorize create-metadata-index skills-index --propertyName=license --type=string
```

- The two metadata indexes must exist **before** the first ingest: Vectorize indexes metadata only on vectors upserted afterwards, and search filters return nothing without them.
- Workers AI (embeddings) and the Analytics Engine dataset `plug_anything_activity` need no setup: the first deploy and the first request create what they need.

Then copy the template and fill it in:

```bash
cp wrangler.company.example.toml wrangler.company.toml
```

In `wrangler.company.toml`, replace `<d1-database-id>` and `<kv-namespace-id>` with the ids the commands above printed, and `<skills.example.com>` with `<host>`. Keep, as the template has them:

- `workers_dev = false` and `preview_urls = false`: Access never covers `*.workers.dev` or preview URLs, so the instance would be public there;
- `run_worker_first = true` under `[assets]`: the Worker's Access check then covers the static files too.

`worker/test/company-config.test.ts` checks that the template declares the same bindings as `wrangler.toml`; it does not read your filled-in copy, so do not remove bindings from it.

Check: `npx wrangler deploy --dry-run --config wrangler.company.toml` lists `env.INSTANCE_MODE ("company")` and every binding without an error.

## 3. Create the Access application and the service tokens

In the Cloudflare dashboard → **Zero Trust**:

1. **Settings**: note the team domain, `<team>.cloudflareaccess.com`.
2. **Access → Service credentials → Service Tokens → Create Service Token**, twice:
   - `plug-anything-ci`, for GitHub Actions (deploy health check, ingest, re-test);
   - `plug-anything-agents`, shared by your agents to get past Access.

   Copy each Client ID and Client Secret when shown (the secret is shown once).
3. **Access → Applications → Add an application → Self-hosted**:
   - Application domain: `<host>`, **path empty**. The application must cover the whole hostname: static files are served before any route, and a path-limited application leaves the rest reachable without Access.
   - Policy 1, action **Allow**: the people who may use the instance (emails, an email domain or an IdP group).
   - Policy 2, action **Service Auth**: include the two service tokens.
4. Open the application → **Overview**: copy the **Application Audience (AUD) Tag**.

What each credential opens (the Worker enforces it, whatever the Access policies allow):

| Caller | Opens |
|---|---|
| A person signed in through Access (SSO) | Every route, `/admin/agents` included |
| A service token alone | `/health` only |
| A service token + `Authorization: Bearer <INGEST_TOKEN>` | Also `POST /admin/ingest` and `POST /admin/retest` (CI) |
| A service token + `Authorization: Bearer pa_agt_…` (agent token, step 7) | The agent routes: `/mcp`, `/s/<id>/mcp`, the registry (`/v0/…`, `/v0.1/…`, `/s/<id>/server.json`), `/.well-known/agent-skills/…`, `/skills/<id>/export/<format>` |

Failed agent-token attempts (malformed, unknown, revoked) are limited to **30 a minute per IP**, then `429 rate_limited`.

Check (after step 6): `curl -sS -o /dev/null -w '%{http_code}\n' https://$HOST/health` without headers answers `302` or `403` (Access), never `200`.

## 4. Set the variables and the secrets

### Worker variables, in `wrangler.company.toml` `[vars]`

| Variable | Value |
|---|---|
| `INSTANCE_MODE` | `company`, exactly. Unset or `public` is the open public hub; **any other value** (`Company`, a trailing space) answers `500 instance_misconfigured` on every request |
| `ACCESS_TEAM_DOMAIN` | `<team>.cloudflareaccess.com` (step 3). Missing or invalid: every request answers `500 instance_misconfigured` |
| `ACCESS_AUD` | The AUD tag (step 3). Same rule |
| `REFERENCE_MODELS` | The models every skill version is measured on, `provider:model`, comma-separated. Each must have a price in `PRICES` (`worker/src/lib/llm.ts`): today `anthropic:claude-haiku-5-5`, `openai:gpt-5-mini`, `openrouter:anthropic/claude-haiku-5-5`, `openrouter:qwen/qwen4-35b-a3b`, `openrouter:z-ai/glm-5.3-flash`, `nvidia:qwen/qwen4-35b-a3b`, `nvidia:z-ai/glm-5.3-flash`. Another model needs its price added there first. Google models are priced but have no project key: they run only on contributors' own keys |
| `REFERENCE_FALLBACKS` | Optional `ref=ref` pairs, the same model id on both sides (e.g. `nvidia:qwen/qwen4-35b-a3b=openrouter:qwen/qwen4-35b-a3b`): when the first provider refuses (401/403/404, 429 after one retry) or has no key, the run starts over on the second. Empty = no fallback |
| `TEST_MONTHLY_CAP_USD` | Monthly cap for runs paid with your project keys; over it, runs wait for the next month |
| `APP_URL` | Leave `http://localhost:8787` here (tests use it). The deploy passes the real one (repository variable below) |

A provider with no project key below is skipped: its runs are recorded as failed with the reason, and no score is shown for that model.

### Worker-only secrets, set once from your machine

These two never leave the Worker. Changing them later breaks stored contributor keys and sessions. If the Worker does not exist yet, Wrangler offers to create it: accept.

```bash
openssl rand -base64 32 | npx wrangler secret put KEY_ENCRYPTION_KEY --config wrangler.company.toml
openssl rand -hex 32 | npx wrangler secret put SESSION_SECRET --config wrangler.company.toml
```

Provider keys for the models in `REFERENCE_MODELS`, also Worker-only (skip the ones you do not use; `ANTHROPIC_API_KEY` is synced by the deploy, below):

```bash
npx wrangler secret put OPENAI_API_KEY --config wrangler.company.toml
npx wrangler secret put OPENROUTER_API_KEY --config wrangler.company.toml
npx wrangler secret put NVIDIA_API_KEY --config wrangler.company.toml
```

Check: `npx wrangler secret list --config wrangler.company.toml` lists them (names only).

### GitHub repository settings

In `<org>/<repo>` → Settings → Secrets and variables → Actions:

| Kind | Name | Value |
|---|---|---|
| Variable | `WRANGLER_CONFIG` | `wrangler.company.toml` |
| Variable | `APP_URL` | `https://<host>` (no trailing slash) |
| Secret | `APP_URL` | `https://<host>` again: the ingest and re-test workflows read the secret |
| Secret | `CLOUDFLARE_API_TOKEN` | An account API token: Workers Scripts, D1, Workers R2 Storage, Workers KV Storage, Queues, Vectorize, Workers AI (Edit), Account Settings (Read); zone of `<host>`: Workers Routes + DNS (Edit) |
| Secret | `CLOUDFLARE_ACCOUNT_ID` | Your account id |
| Secret | `INGEST_TOKEN` | `openssl rand -hex 32` |
| Secret | `ANTHROPIC_API_KEY` | Your Anthropic key. Required by the Worker config (`[secrets] required`) and by the PR scan's LLM pass, even if no Anthropic model is in `REFERENCE_MODELS` |
| Secret | `OAUTH_GITHUB_CLIENT_ID`, `OAUTH_GITHUB_CLIENT_SECRET` | A GitHub OAuth App with callback `https://<host>/auth/github/callback`, for contributors' own provider keys (`/contribute/keys`). Required by the Worker config; GitHub forbids secret names starting with `GITHUB_` |
| Secret | `CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET` | The `plug-anything-ci` service token (step 3). The deploy health check, ingest and re-test send it to get past Access |
| Secret | `BRAVE_SEARCH_API_KEY` | Optional: the PR scan's web plagiarism search |

`wrangler deploy` refuses to run while any `[secrets] required` secret is missing on the Worker. The deploy workflow syncs `INGEST_TOKEN`, `ANTHROPIC_API_KEY` and `GITHUB_CLIENT_*` from the GitHub secrets before deploying; `KEY_ENCRYPTION_KEY` and `SESSION_SECRET` must already be set (above).

With `WRANGLER_CONFIG` and `APP_URL` unset, the workflows deploy the public hub (`wrangler.toml`, `https://pluganything.com`): set both before the first run.

## 5. Apply the migrations

```bash
npx wrangler d1 migrations apply DB --remote --config wrangler.company.toml
```

Every deploy runs the same command first, so this step only matters if you want the database ready before the first deploy. Migrations are forward-only.

Check: `npx wrangler d1 migrations list DB --remote --config wrangler.company.toml` reports no migration left to apply.

## 6. Add your content, then deploy and ingest

**Skills.** The catalog is the `skills/` folder: one folder per skill, `skills/<category>/<name>/` with `SKILL.md`, optional `references/` and `evals/`, and `PROVENANCE.json` (format: `/docs/contribute` on your instance). Keep, remove or replace the public skills that came with the copy: every skill ingested is measured on `REFERENCE_MODELS`, which counts against `TEST_MONTHLY_CAP_USD`. Add skills by pull request: the PR checks validate format, limits, license and provenance, and scan for injections. The `PR scan` job needs `ANTHROPIC_API_KEY`; its SARIF upload needs GitHub Advanced Security on a private repository (the upload never blocks the check).

**MCP servers.** List the company's own MCP servers in `config/servers.json`: an array of `server.json` objects (schema `2025-12-11`). Example:

```json
[
  {
    "$schema": "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json",
    "name": "com.acme/crm",
    "description": "Acme CRM tools.",
    "version": "1.2.0",
    "remotes": [
      {
        "type": "streamable-http",
        "url": "https://crm.acme.example/mcp",
        "headers": [{ "name": "Authorization", "description": "Your own CRM token", "isRequired": true, "isSecret": true }]
      }
    ]
  }
]
```

Rules, checked by the PR checks and again by the Worker (which drops a failing entry with one log line):

- an `https` remote is required; `packages` are refused;
- headers and URL variables may declare what the agent brings, never a `value` or `default`;
- no URL with a user, a password, or a query parameter named like `key`, `token`, `secret`, `password`, `auth`, `credential` or `signature`;
- names under `io.github.simonediroma/` are reserved for skill servers; names must be unique.

The instance only lists these servers. Agents connect to each one directly, with their own credentials; the instance never proxies them and stores no credential for them.

**Deploy.** Merge to `main` (or Actions → **Deploy** → Run workflow). For the first deploy, run it manually with **ingest_all** checked, to load every skill already in the repository. The workflow runs typecheck and tests, applies the migrations, syncs the secrets, deploys with `--config $WRANGLER_CONFIG --var APP_URL:$APP_URL`, checks `/health` with the CI service token, then ingests the changed skills (all of them with **ingest_all**). New versions are measured on `REFERENCE_MODELS` in the background.

Check:

```bash
curl -sS -H "CF-Access-Client-Id: $CI_ID" -H "CF-Access-Client-Secret: $CI_SECRET" https://$HOST/health
```

returns `{"ok":true}`. Open `https://<host>/` in a browser: you sign in through Access and see the catalog.

## 7. Issue the first agent token

1. In a browser, signed in through Access, open `https://<host>/admin/agents`.
2. Enter the agent's name (1–80 characters) and create the token.
3. Copy the token (`pa_agt_…`) now: it is shown once, and only its SHA-256 hash is stored.

Give each agent its own token, so one agent can be seen and cut off without touching the others. Service tokens and agent tokens cannot open `/admin/agents`: only a person can issue or revoke.

Check: the token is listed on `/admin/agents` as active.

## 8. Connect an agent

The agent sends three headers on every request: the shared agents' service token (to get past Access) and its own agent token.

In Claude Code:

```bash
claude mcp add --transport http plug-anything https://<host>/mcp \
  --header "CF-Access-Client-Id: <agents client id>" \
  --header "CF-Access-Client-Secret: <agents client secret>" \
  --header "Authorization: Bearer <agent token>"
```

In other hosts, add a remote MCP server with the same URL and headers:

```json
{ "mcpServers": { "plug-anything": { "type": "http", "url": "https://<host>/mcp", "headers": { "CF-Access-Client-Id": "<agents client id>", "CF-Access-Client-Secret": "<agents client secret>", "Authorization": "Bearer <agent token>" } } } }
```

Keep these values in the host's secret store, not in a committed file.

Check:

```bash
curl -sS -X POST https://$HOST/mcp \
  -H "CF-Access-Client-Id: $AGENTS_ID" -H "CF-Access-Client-Secret: $AGENTS_SECRET" \
  -H "Authorization: Bearer $AGENT_TOKEN" \
  -H 'content-type: application/json' -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"check","version":"0"}}}'
```

answers a `data:` line with `"result"` and `"serverInfo"`. The same request without the `Authorization` header answers `401`. Your listed MCP servers appear in `https://<host>/v0.1/servers` (same headers), after the skill servers.

**Usage and revocation.** Every request made with an agent token is logged in Analytics Engine (`plug_anything_activity`) with the token id, never the token. **Revoke** on `/admin/agents` takes effect on the next request; revoked tokens stay listed for audit.

## 9. Roll back

- **Worker code:** `npx wrangler deployments list --config wrangler.company.toml`, then `npx wrangler rollback <version-id> --config wrangler.company.toml` (no id = the previous version). Check `/health` as in step 6.
- **Database:** migrations are forward-only. A rollback to code older than a migration runs against the new schema; to undo a migration, add a new one. Export a copy before risky changes: `npx wrangler d1 export plug-anything --remote --output backup.sql --config wrangler.company.toml`.
- **A skill:** revert its pull request; the next deploy ingests the previous content as the current version (published versions never change, so its earlier scores come back).
- **A listed server:** remove it from `config/servers.json` and deploy.
- **An agent:** revoke its token on `/admin/agents`. To cut off every agent at once, revoke the `plug-anything-agents` service token in Zero Trust (people keep their SSO access).
- **The whole instance:** remove the Worker's custom domain (Workers & Pages → the Worker → Settings → Domains & Routes) or `npx wrangler delete --config wrangler.company.toml`. Data in D1, R2 and KV stays until you delete those resources.

## Troubleshooting

| Symptom | Cause |
|---|---|
| Every request answers `500 instance_misconfigured` | `INSTANCE_MODE` is not exactly `company` or `public`, or `ACCESS_TEAM_DOMAIN` / `ACCESS_AUD` is missing or invalid |
| `401 unauthorized` with a valid service token on `/mcp` | The agent token is missing, unknown or revoked: a service token alone opens `/health` only |
| `429 rate_limited` on agent routes | More than 30 failed agent-token attempts a minute from that IP: fix the token and wait a minute |
| Deploy fails: missing required secrets | Set `KEY_ENCRYPTION_KEY` and `SESSION_SECRET` on the Worker (step 4), and the GitHub secrets synced by the deploy |
| Health check fails after a successful deploy | `CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET` missing, or that service token is not in the application's Service Auth policy |
| Search finds nothing right after ingest | Vectorize applies upserts asynchronously (about a minute), or the metadata indexes were created after the first ingest: create them and run the deploy with **ingest_all** again |
| A listed server does not appear | It breaks a rule above: the PR checks name the rule; the Worker drops it with a log line (`npx wrangler tail --config wrangler.company.toml`) |

## Be counted

The instance sends us nothing. If you run it in production and want it counted toward the project's adoption goal, open an issue on `simonediroma/plug-anything` with your number of agents.
