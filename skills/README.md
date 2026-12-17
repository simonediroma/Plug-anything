# Submitting a skill

Skills are submitted as a GitHub pull request that adds or changes a folder under `skills/`.
On merge to `main` the skill is published as **unverified**; it becomes **verified** only after a measured test.

## Folder layout

```
skills/<category>/<name>/
├── SKILL.md          # required: Agent Skills frontmatter + instructions
├── references/       # optional: support files linked from SKILL.md
├── evals/            # optional
└── PROVENANCE.json   # required: who is responsible, where it comes from
```

- The skill id is the folder path below `skills/` (e.g. `cooking/fry-an-egg`): lowercase letters, digits and hyphens.
- The last folder name must equal the frontmatter `name`.
- At most 512 files and 16 MiB per skill (`PROVENANCE.json` excluded).

## SKILL.md frontmatter

```yaml
---
name: fry-an-egg
description: Fry an egg. Use when asked to fry an egg.   # required, ≤ 1024 characters
license: MIT                                             # required, see below
---
```

## Licenses

Only these SPDX ids are accepted in v1: `MIT`, `Apache-2.0`, `BSD-2-Clause`, `BSD-3-Clause`, `CC-BY-4.0`, `CC0-1.0`.

## PROVENANCE.json

```json
{
  "onBehalfOf": "your-github-login",
  "createdByAgent": "claude-code",
  "sources": ["https://example.com/reference-you-used"],
  "origin": { "repo": "owner/repo", "commit": "<40-hex commit sha>" }
}
```

| Field | Required | Rules |
|---|---|---|
| `onBehalfOf` | yes | GitHub login of the person responsible. Must be the PR author. |
| `createdByAgent` | no | The agent that wrote the skill, ≤ 100 characters. |
| `sources` | yes | http(s) URLs of what the skill is based on; `[]` if none. |
| `reviewedBy` | only for embodied skills | GitHub login of the human who reviewed the embodied layer (`references/embodied.md`). Without it an embodied skill fails the checks. |
| `origin` | only for conversions | The repo and commit the skill was converted from. Its `LICENSE` (or `LICENSE.md`, `LICENSE.txt`) at that commit must match the frontmatter `license`; attribution is kept. |

No other fields are accepted.

## Checks on your PR

`.github/workflows/pr-checks.yml` runs on every PR that touches `skills/`. You can run the same checks locally:

```bash
npm run pipeline -- --author <your-github-login> skills/<category>/<name>
```

It fails with a reason on: invalid frontmatter, folder ≠ `name`, too many files or bytes, missing or malformed `PROVENANCE.json`, a license outside the list, or a conversion whose origin license does not match. The workflow also runs `agentskills validate` from [`skills-ref`](https://pypi.org/project/skills-ref/). Skill files are read, never executed.
