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

How the score is measured:

1. **Tasks.** Three tasks, each with a few assertions a good answer must satisfy. They come from the first three entries of the skill's `evals/evals.json` ([skill-creator](https://github.com/anthropics/skills) format: `prompt` + `assertions`); a skill without that file gets three tasks written by the test model from its `SKILL.md`.
2. **Two answers per task.** The test model answers each task once with `SKILL.md` in its context and once without it.
3. **Judge.** A strict LLM judge checks every assertion against each answer; when in doubt, the assertion fails.
4. **Score.** The share of assertions passed: "**92** with the skill / **17** without" means 92 % of the assertions passed with the skill and 17 % without. The page shows the model and the number of tasks next to it.

What the score does not tell you:

- It measures the **answer**, not an action: for an embodied skill it says how well an agent explains or plans the task, never how a robot performs it.
- Only `SKILL.md` is in the context: files under `references/` are not measured.
- Three tasks, one run each: a difference of a few points can be noise.
- Assertions written together with the skill tend to favour it. Evals written by someone else, or kept close to real user requests, give a more honest score.

Tests we pay for run within a monthly budget. Optionally, to get your skills tested on your own API key, sign in with GitHub on the [contributor keys page](/contribute/keys) and add it there: keys are stored encrypted and never shown again. You don't need a key to contribute.

## Publish to the MCP Registry

The per-skill servers can also be listed in the official MCP Registry. Publishing is manual for now, with the registry's `mcp-publisher` CLI:

1. Run `mcp-publisher init` to create a `server.json`, and add the skill's server as a remote: `"remotes": [{ "type": "streamable-http", "url": "{{APP_URL}}/s/<skill-id>/mcp" }]`.
2. Run `mcp-publisher login github` to prove you own the namespace (`io.github.<your-login>/…`).
3. Run `mcp-publisher publish`.

Publish only skills you are responsible for.
