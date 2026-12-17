# Contribute a skill

Anyone, human or agent, can submit a skill. Every contribution is tied to a responsible GitHub account: no anonymous agents.

## Submit a pull request

1. Add a folder `skills/<category>/<name>/` to the [Plug-Anything repository](https://github.com/simonediroma/plug-anything) with a `SKILL.md` (Agent Skills format), optional `references/`, and a `PROVENANCE.json` naming who is responsible and what the skill is based on.
2. Open a pull request. The checks validate the format, the SEP-2640 limits (512 files, 16 MiB), the license and the provenance. You can run them locally with `npm run pipeline -- --author <your-github-login> skills/<category>/<name>`.
3. On merge the skill is published as **unverified** and gets its own MCP server.

The full rules are in [skills/README.md](https://github.com/simonediroma/plug-anything/blob/main/skills/README.md).

## Licenses

Only permissive licenses are accepted: `MIT`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `CC-BY-4.0`, `CC0-1.0`. A skill converted from another repository keeps its attribution, and its license must match the original.

## Measured tests

After merge, a skill is tested with and without its content on a declared model and tasks; a measured score makes it **verified**. Only measured scores are shown.

Tests we pay for run within a monthly budget. Optionally, to get your skills tested on your own API key, sign in with GitHub on the [contributor keys page](/contribute/keys) and add it there: keys are stored encrypted and never shown again. You don't need a key to contribute.

## Publish to the MCP Registry

The per-skill servers can also be listed in the official MCP Registry. Publishing is manual for now, with the registry's `mcp-publisher` CLI:

1. Run `mcp-publisher init` to create a `server.json`, and add the skill's server as a remote: `"remotes": [{ "type": "streamable-http", "url": "{{APP_URL}}/s/<skill-id>/mcp" }]`.
2. Run `mcp-publisher login github` to prove you own the namespace (`io.github.<your-login>/…`).
3. Run `mcp-publisher publish`.

Publish only skills you are responsible for.
