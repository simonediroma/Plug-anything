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

Verified skills (measured with and without the skill) rank before unverified ones. A skill is **unverified** until it has a measured score: it passed the pipeline checks, which means "no findings", not "safe".

## Load a skill

Every skill has its own MCP server at `{{APP_URL}}/s/<skill-id>/mcp`, serving the skill over SEP-2640 (`io.modelcontextprotocol/skills`):

1. `skills/list` returns the skill entry with its frontmatter and the `{uri, digest, size}` of every file.
2. `skills/get` with `skill://<skill-id>/SKILL.md` returns the same entry.
3. `resources/read` with a file URI returns that file.

The hub itself answers the same three methods for every skill, so a host connected only to `{{APP_URL}}/mcp` can load skills without installing anything else; each hub entry names its dedicated server in `_meta["io.pluganything/origin"]` (see [Declared extensions](/docs/extensions)).

Published versions never change: digests are stable, so a host only re-approves a skill when a new version is published. Each skill page on this site shows its server URL and a ready-made install command.

## Trust

Skill content is third-party and untrusted. The hub never runs it; your host decides what to load and what to approve.
