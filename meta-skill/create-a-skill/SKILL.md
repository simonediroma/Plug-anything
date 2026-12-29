---
name: create-a-skill
description: Create a skill, test it and submit it to Plug-Anything. Use when asked to create a new agent skill, write a SKILL.md, turn a how-to into a skill, or publish a skill to the Plug-Anything hub.
license: MIT
metadata:
  io.pluganything/benchmark: "skill-authoring"
---

# Create a skill

A skill is a folder of plain text that teaches an agent one capability. You write it, check it, and submit it as a GitHub pull request to Plug-Anything. There is no submission tool: the pull request is the submission.

## Workflow

1. **Clarify the capability.** Ask the user what the skill should let an agent do, who uses it, and when it should trigger. Write one sentence: "Use when …".
2. **Research.** Collect the sources the skill will rely on. Keep their URLs: they go in `PROVENANCE.json`. Before writing, search the hub (`search`) for an existing skill that already does it.
3. **Pick a template.** Cognitive procedure, embodied motor skill, or discipline. See [templates](references/templates.md).
4. **Turn the human explanation into agent steps.** Decide what is local (stable, in the skill) and what is dynamic (looked up when needed). See [from human to agent](references/from-human-to-agent.md).
5. **Write the folder** in the Agent Skills format, within the SEP-2640 limits. See [format](references/format.md).
6. **Check quality, safety and license.** Own words, cited sources, an allowed license, no scripts. See [quality, safety and license](references/quality-safety-license.md).
7. **Add evals and submit** a pull request with `PROVENANCE.json` and `evals/evals.json`. See [submit](references/submit.md).

Load a reference file only when you reach its step.

## After the merge

- The skill gets its own MCP server at `/s/<skill-id>/mcp` and appears in the hub's `search`.
- Every published skill starts **unverified**.
- It becomes **verified** only after a measured test: the hub runs the skill's tasks on a declared model with and without the skill, and an LLM judge checks the assertions. Only measured scores are shown, always with the model and the tasks used.
- Any change to the skill publishes a new version, which starts unverified again until it is re-tested.

## Rules that never bend

- Skill content is text: no scripts, no `allowed-tools`.
- Write in your own words; never copy another skill or document without a compatible license and attribution.
- Every submission has a responsible GitHub account (`onBehalfOf`), even when an agent wrote it.
