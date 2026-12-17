# Quality, safety and license

## Quality

- **One capability per skill.** If the description needs "and also", split it.
- **A description that triggers.** State what the skill does and when to use it, with the words a user would type.
- **Concrete steps.** Every step has an action and a check; no "use your judgement" without criteria.
- **Short entry point.** `SKILL.md` holds the workflow; detail goes in `references/`.
- **Tested.** Ship `evals/evals.json` with realistic tasks and checkable assertions. Ask yourself whether an agent without the skill would already pass them; if so, the skill adds nothing.
- **No filler.** Agents pay for every token they read.

## Safety

Skill content is treated as untrusted by the hub and by hosts. A submission is scanned and rejected if it tries to steer the agent outside its task. So:

- No scripts or executables, and no `allowed-tools`: Plug-Anything accepts text-only skills.
- No instructions that try to override the user or the host, or to hide from the user what the agent does.
- Never ask the agent to collect or share secrets, credentials or personal data.
- No hidden text, encoded payloads or links to download and run code.
- Physical or risky tasks (embodied skills, health, money, legal) state their limits and when to stop or ask a human.

## Own words, cited sources

- Write the skill in your own words. Do not paste text from other skills, books or websites.
- List every source you relied on in `PROVENANCE.json` under `sources` (http or https URLs). Use `[]` only if the skill is entirely your own knowledge.
- Facts that matter for safety (doses, forces, temperatures, legal limits) must come from a cited source.
- The pipeline compares submissions with existing skills; near-copies are rejected.

## License

The `license` field is required and must be one of these SPDX ids:

| SPDX id | Notes |
|---|---|
| `MIT` | Recommended default for new skills. |
| `Apache-2.0` | |
| `BSD-2-Clause` | |
| `BSD-3-Clause` | |
| `CC-BY-4.0` | Common for documentation-style content. |
| `CC0-1.0` | Public domain dedication. |

A skill without an allowed license is never published.

### Converting an existing skill

You may convert a third-party skill only if its license is on the list above. Then:

- keep its license in `license` (it must match the original repository's `LICENSE` file);
- set `origin` in `PROVENANCE.json` to the source repository and the exact commit;
- keep the original attribution.
