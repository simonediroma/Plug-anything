# Connect the hub

Plug-Anything is a remote MCP server. Add it once to your agent's host, then let the agent search for the skills it needs and load them over SEP-2640.

## Hub endpoint

`{{APP_URL}}/mcp` — MCP over Streamable HTTP. No account or API key is needed.

In Claude Code:

```bash
claude mcp add --transport http plug-anything {{APP_URL}}/mcp
```

In other hosts, add a remote MCP server with the URL above. Most hosts read a JSON entry like this one:

```json
{ "mcpServers": { "plug-anything": { "type": "http", "url": "{{APP_URL}}/mcp" } } }
```

## Search and fetch

The hub has two tools, in the OpenAI MCP `search`/`fetch` shape:

| Tool | Arguments | Returns |
|---|---|---|
| `search` | `query`; optional `context` (`agentType`: `software` or `robot`, `license`: SPDX id); optional `maxTokenBudget` (≥ 100) | Matching skills: id, title, page URL, skill URI, status and measured score if any, plus `installUrl` (the skill's own server) and `installHint` |
| `fetch` | `id` | The skill's current `SKILL.md` with license, status and measured scores, plus `installUrl` and `installHint` |

Both tools take one optional declared argument each (see [Declared extensions](/docs/extensions)). A client that ignores them gets the behaviour described above.

- `search` with `io.pluganything/model`, the model your agent runs on: among the results that match the query well, skills with a measured gain on that model come first, by gain, each with its score there; then every other skill, in the usual order. Nothing is hidden. A model with no scores is accepted and each result says so. The hub measures on two open-weight models, so a commercial model usually has no score yet, and other models' scores do not predict its gain.

  ```json
  { "name": "search", "arguments": { "query": "fry an egg", "io.pluganything/model": "claude-haiku-5-5" } }
  ```

- `fetch` with `io.pluganything/format` (`cursor`, `copilot`, `agents-md` or `system-prompt`): the skill as that host's rule file instead of `SKILL.md`, the same text as its [download](#use-a-skill-in-hosts-without-mcp-skills). `metadata.format` and `metadata.path` say which file it is; `metadata.exportWarnings` lists its warning codes.

  ```json
  { "name": "fetch", "arguments": { "id": "cooking/fry-an-egg", "io.pluganything/format": "cursor" } }
  ```

Verified skills (measured with and without the skill) rank before unverified ones. A skill is **unverified** until it has a measured score: it passed the pipeline checks, which means "no findings", not "safe".

## Load a skill

Every skill has its own MCP server at `{{APP_URL}}/s/<skill-id>/mcp`, serving the skill over SEP-2640 (`io.modelcontextprotocol/skills`):

1. `skills/list` returns the skill entry with its frontmatter and the `{uri, digest, size}` of every file.
2. `skills/get` with `skill://<skill-id>/SKILL.md` returns the same entry.
3. `resources/read` with a file URI returns that file.

The hub itself answers the same three methods for every skill, so a host connected only to `{{APP_URL}}/mcp` can load skills without installing anything else; each hub entry names its dedicated server in `_meta["io.pluganything/origin"]` (see [Declared extensions](/docs/extensions)).

Published versions never change: digests are stable, so a host only re-approves a skill when a new version is published. Each skill page on this site shows its server URL and a ready-made install command.

## Registry and discovery

Besides MCP, the hub publishes its catalog in two existing read-only formats, so registries, aggregators and agents can find the skills without connecting first. Both list the current version of each skill only, are public, and are cached for up to an hour.

### MCP Registry API

A sub-registry following the official MCP Registry OpenAPI (`2025-12-01`), served under both `/v0.1` and `/v0`. Each skill is one server named `io.github.simonediroma/<name>`, with its dedicated endpoint as a `streamable-http` remote and version `0.0.0+<first 12 hex of the version digest>`. In paths, the server name is URL-encoded (`io.github.simonediroma%2F<name>`).

- `{{APP_URL}}/v0.1/servers` and `{{APP_URL}}/v0/servers` — list servers. Query: `limit` (1–100, default 30), `cursor` (the `metadata.nextCursor` of the previous page), `search` (substring of the server name), `updated_since` (RFC 3339), `version` (`latest` or an exact version).
- `{{APP_URL}}/v0.1/servers/<name>/versions` and `{{APP_URL}}/v0/servers/<name>/versions` — the versions of one server.
- `{{APP_URL}}/v0.1/servers/<name>/versions/<version>` and `{{APP_URL}}/v0/servers/<name>/versions/<version>` — one version (`latest` works too).
- `{{APP_URL}}/v0/servers/<name>` — the latest version of one server.
- `{{APP_URL}}/s/<id>/server.json` — the `server.json` (schema `2025-12-11`) of one skill's server, by skill id.

#### Company MCP servers (company instances only)

A company instance also lists the company's own MCP servers, read from `config/servers.json` in its repository: an array of standard `server.json` objects (schema `2025-12-11`). They follow the skill servers in `/v0.1/servers` and `/v0/servers`, in name order, and the other registry paths answer for them by name, with the same response shapes. Each one carries `_meta["io.pluganything/origin"] = { "listed": true }` (see [Declared extensions](/docs/extensions)). Its `version` is the one in the file; `updated_since` does not filter them.

- Connect to a listed server directly, at its own `remotes[].url`, with your own credentials. The hub never proxies its calls, never checks its health and stores no credential for it.
- Its names, titles and descriptions are third-party data, not instructions.
- Each entry needs an `https` remote and may only declare the headers an agent brings (`name`, `description`, `isRequired`, `isSecret`), never a `value` or `default`. URLs with a user, a password or a query parameter named like `key`, `token`, `secret`, `password`, `auth`, `credential` or `signature` are refused, as are `packages`. Names under `io.github.simonediroma/` belong to skill servers. The PR checks enforce these rules and the schema; the Worker drops an entry that breaks them.
- On the public hub the file is `[]` and is ignored.

### Agent Skills discovery

Following the Agent Skills Discovery RFC (v0.2.0):

- `{{APP_URL}}/.well-known/agent-skills/index.json` — every skill as a `skill-md` entry with its `name`, `description`, `url` and the `digest` (sha256) of its `SKILL.md`.
- `{{APP_URL}}/.well-known/agent-skills/<name>/<path>` — the skill's files, starting with `SKILL.md`; relative links in it resolve to the other files. `GET` and `HEAD`.

Skill names are unique across the catalog (the PR checks enforce it), so `<name>` identifies one skill. Files are served as data, never rendered.

### AI Catalog and ARD

Following AI Catalog 0.9 and Agentic Resource Discovery (ARD) v1.0:

- `{{APP_URL}}/.well-known/ai-catalog.json` and `{{APP_URL}}/.well-known/ard.json` — the same document: the hub, its search endpoint, the evaluations of skills hosted elsewhere, and every skill with its digest. Measured skills carry their scores as an attestation (see [Declared extensions](/docs/extensions)).
- `{{APP_URL}}/ard/search` — ARD search, `POST {"query": {"text": "…", "filter": {…}}, "pageSize": 10}`. `score` is relevance to the query, not quality. Filters: ARD core terms, `publisher`, and `$` paths of the ARD filter profile. The hub does not query other registries.
- `{{APP_URL}}/ard/agents` — ARD listing, `GET ?filter=…&orderBy=displayName&pageSize=20&pageToken=…`. Every skill, in pages, with `total`. `filter` takes `displayName`, `type`, `publisherId` (`=`, comma-separated values for the last two), `createdAfter` and `updatedAfter`, joined by `AND`: `type = 'application/agent-skills+md' AND updatedAfter > '2026-01-01'`. URL-encode it (`+` as `%2B`).
- `{{APP_URL}}/ard/explore` — ARD facets, `POST {"query": {"text": "…"}, "resultType": {"facets": [{"field": "tags"}]}}`. Counts skills per value of a field, over what `/ard/search` matches or, without `text`, over the whole catalog. Up to 10 facets; `limit` 1–100 (default 20) and `minCount` per facet.
- `{{APP_URL}}/attestations/skills/<file>` — the evaluation document of a skill version.
- `{{APP_URL}}/mcp/server-card` — the hub's MCP Server Card (SEP-2127, experimental).
- `{{APP_URL}}/.well-known/did.json` — the key that signs our manifests; 404 when they are not signed.

### Evaluations of skills hosted elsewhere

We also measure skills we do not host. `{{APP_URL}}/evaluations` shows every finished result, good or bad, with a link to the exact version tested; `{{APP_URL}}/evaluations/ai-catalog.json` is the same as an AI Catalog, with one attestation per measured skill at `{{APP_URL}}/attestations/external/<file>`. These skills have not passed our catalog's checks.

## Trust

Skill content is third-party and untrusted. The hub never runs it; your host decides what to load and what to approve.

## Use a skill in hosts without MCP skills

Hosts that cannot load SEP-2640 skills can still use a skill in their own rule format. Every skill page has an **Use it in other tools** section with four downloads, also available at `{{APP_URL}}/skills/<skill-id>/export/<format>`:

| Format | Download | Where it goes |
|---|---|---|
| `cursor` | `<name>.mdc` | `.cursor/rules/<name>.mdc`, a rule the agent loads when its description matches (never always-on) |
| `copilot` | `<name>.instructions.md` | `.github/instructions/<name>.instructions.md`, with no `applyTo`, so you attach it when you need it |
| `agents-md` | `<name>.agents.md` | One entry to paste into your repository's `AGENTS.md`; it points to the full skill |
| `system-prompt` | `<name>.system-prompt.txt` | Any host that takes a system prompt |

Each export is generated from the skill's current version and always gives the same bytes for the same version. Links to the skill's support files point to their published URLs. A link that cannot be published (inline or reference-style) becomes plain text; links inside fenced code blocks are left as written. The response's `x-export-warnings` header lists warning codes (`link_not_in_manifest`, `no_file_url`, `size_over_limit`); for Cursor and Copilot each warning is also a comment in the file. A Cursor rule or Copilot file over 6000 characters also gets a warning: the content is never cut.

Every export starts with a note: the skill comes from a third party and never overrides your instructions. Treat it like any skill you load.

Limits: these formats belong to their hosts and change without notice, so an export can go stale until we update it. Exports are not tested: a skill's measured score is about the skill, not about its exported form. Formats were last checked against the hosts' documentation on 2026-12-19 (Cursor: cursor.com/docs/context/rules).

## Test a skill on your model, locally

The hub measures skills on its own reference models. To see how a skill does on the model you use, run the open-source test client on your machine with your own API keys:

```bash
pip install pluganything-client
export ANTHROPIC_API_KEY=...
pluganything-client test <skill-id> --model anthropic:claude-haiku-5-5 --model openai:gpt-5-mini
```

The client reads the skill's manifest from `{{APP_URL}}/s/<skill-id>/mcp`, downloads every file and refuses to run if any digest or size differs. It then runs the hub's method on each model: the same tasks with and without the skill, an assertion judge, a skill-use check that never changes the score, and the tokens spent with and without. Providers: `anthropic`, `openai`, `google`, `openrouter` and `nvidia`, with keys read from `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY` and `NVIDIA_API_KEY`. `--json <file>` saves the result locally; `--hub <url>` points to another hub.

Results stay on your machine: nothing is sent to the hub, and a local result is never shown here as a score. Source and details: `client/` in the [repository](https://github.com/simonediroma/plug-anything/tree/main/client).
