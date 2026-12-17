# Format: Agent Skills + SEP-2640

## Folder

```
skills/<category>/<name>/
├── SKILL.md          # required
├── references/       # optional: detail loaded on demand
├── evals/evals.json  # recommended: the tasks used to measure the skill
└── PROVENANCE.json   # required by Plug-Anything; not a skill file
```

- The skill id is the folder path below `skills/`, for example `cooking/fry-an-egg`.
- Path segments use lowercase letters, digits and hyphens only.
- The last segment must equal the `name` in the frontmatter.

## SKILL.md

`SKILL.md` starts with a YAML frontmatter block, then Markdown instructions.

```yaml
---
name: fry-an-egg
description: Fry an egg in a pan. Use when asked to cook or fry an egg.
license: MIT
---
```

| Field | Rule |
|---|---|
| `name` | Required. Same as the folder name. |
| `description` | Required, at most 1024 characters. Say what the skill does **and** when to use it: agents choose skills by this text, and the hub's search indexes it. |
| `license` | Required on Plug-Anything. One of the allowed SPDX ids (see quality-safety-license). |
| `metadata` | Optional map of strings. Plug-Anything extensions live here under `io.pluganything/*` (for example the embodied layer). |

Do not add `allowed-tools`: Plug-Anything skills are text only.

## Progressive disclosure

An agent reads the `description` first, then `SKILL.md` when the skill applies, then a reference file only when a step needs it. So:

- Keep `SKILL.md` short: the workflow and the rules that always apply.
- Move detail (long tables, per-case procedures, background) into `references/<topic>.md`.
- Link each reference from `SKILL.md` with a relative path, such as `[physics](references/physics.md)`, and say when to load it.
- Links must point to files that exist in the folder; a broken link leaves the agent with nothing.

## SEP-2640 delivery

Plug-Anything serves each skill over MCP with the SEP-2640 skills extension:

- Each file becomes a resource `skill://<skill-id>/<path>`, for example `skill://cooking/fry-an-egg/references/embodied.md`.
- The skill's manifest lists every file with its sha256 digest and size. Hosts approve a skill by those digests, so a published version never changes: any edit is a new version.
- Limits per skill: at most **512 files** and **16 MiB** in total (`PROVENANCE.json` excluded). The pipeline rejects a skill above either limit.
