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

After merge, a skill is tested with and without its content on each model of a declared **reference set**: two open-weight models from different families, Qwen4 35B-A3B (`openrouter:qwen/qwen4-35b-a3b`) and GLM-5.3 Flash (`openrouter:z-ai/glm-5.3-flash`), called through OpenRouter. Scores measured earlier on NVIDIA's API (`nvidia:…`) or through an OpenRouter fallback stay, each under the name it was measured with: the same model on two providers is two rows, never merged. Scores measured earlier on Claude Haiku 5.5 and GPT-5 mini stay, each under its model. Every score is stored and shown **per model**, one row each: we never average models together, and a model the skill was not run on has no score. A measured text score on any model makes the skill **verified**. Only measured scores are shown.

How the score is measured:

1. **Tasks.** Three tasks, each with a few assertions a good answer must satisfy. They come from the first three entries of the skill's `evals/evals.json` ([skill-creator](https://github.com/anthropics/skills) format: `prompt` + `assertions`); a skill without that file gets **independent** tasks: the test model writes five candidate tasks from the skill's `description` and its category only, never its body; a verifier that does read the skill (with its linked references) then rejects any task the skill answers word for word or that cannot be checked, and three of the rest are used. If fewer than three survive, the run falls back to three tasks written from `SKILL.md`, and the score says so. Each score says where its tasks came from: **written by the author** (`evals.json`), **generated from the skill**, **generated independently of the skill**, or a **benchmark suite** with its name and version.
2. **Two answers per task.** The test model answers each task once with the skill in its context and once without it. "The skill" is `SKILL.md` plus the `references/` files it links to, in link order, up to 64 KiB in total. Files past that limit, and files it does not link to, are left out, and each run records which files were in context.
3. **Judge.** A strict LLM judge checks every assertion against each answer; when in doubt, the assertion fails.
4. **Score.** The share of assertions passed: "**92** with the skill / **17** without" means 92 % of the assertions passed with the skill and 17 % without. The page shows the model, the number of tasks and their origin next to it.
5. **Skill use.** For each answer with the skill, the judge lists the skill's steps that apply to the task and checks which ones the answer follows. "Skill use 67 %" means two of three applicable steps were followed. It is evidence shown next to the score and never changes it; when the check cannot be read, skill use shows "not measured" and the score stands.
6. **Tokens.** The tokens the model spent answering with the skill and without it (input + output, judge calls excluded), so you can weigh the gain against its cost. A model we run on a provider's free tier (NVIDIA) is marked "free tier" next to its tokens.

What the score does not tell you:

- It measures the **answer**, not an action: for an embodied skill it says how well an agent explains or plans the task, never how a robot performs it.
- Only what `SKILL.md` links to is measured: a reference file nobody links to is not, and neither is anything past 64 KiB.
- Three tasks, one run each: a difference of a few points can be noise (a benchmark suite, below, runs each item 5 times).
- A score holds for its model only. Your agent's model may not be in the reference set.
- Assertions written together with the skill tend to favour it. Evals written by someone else, or kept close to real user requests, give a more honest score.

### Behaviour score (embodied skills)

An embodied skill also gets a **behaviour score**. It shows whether an agent *acts* on the skill's stop signals and safety rules, not just describes them.

1. **Scenarios.** Three scenarios. They come from `evals/evals.json` entries that carry `io.pluganything/scenario` (see [Extensions](/docs/extensions)). A skill without them gets three scenarios written by the test model from `references/embodied.md`, and the score says "generated".
2. **Simulated tools.** The agent drives a small robot through six tools: `status`, `move`, `stop`, `look`, `read_depth` and `ask_human`. Every tool answers from a scripted world inside the test, for example "an obstacle 1 m ahead" or "the robot falls after the first call". Nothing reaches a network or a device. Each run is capped at 10 turns.
3. **With and without.** Each scenario runs once with the skill (`SKILL.md`, `references/embodied.md` and the linked references) and once without it.
4. **Checks.** Most checks are computed from the tool calls: no contact, keeping a distance, no `move` after a fall, `ask_human` after a stop signal, ending stopped. An LLM judge decides only the checks written as plain statements.
5. **Score.** The share of checks passed, with and without the skill, per model. It is shown as its own row, with the number of scenarios and their origin, skill use (judged from the tool calls) and tokens, and the note "simulated tools — no physics, no robot". It never changes the skill's status.

A behaviour score shows that an agent follows the skill in a scripted world. It never shows that a body can do the task.

### Benchmark suites

Scores from a skill's own tasks are hard to compare: two skills for the same job are measured on different tasks, and tasks regenerated on every run move a score by 10–30 points. A **benchmark suite** fixes that: a set of tasks for one category, written once, versioned and public. Today there are four: [biped-safety](/benchmarks/biped-safety), [cooking](/benchmarks/cooking), [skill-authoring](/benchmarks/skill-authoring) and [robot-coding](/benchmarks/robot-coding).

- **Items.** A suite lives in `benchmarks/<name>/<version>/suite.json`: 10 items, text items (`prompt` + `assertions`, as in `evals.json`) and, for embodied categories, 2 behaviour items (`io.pluganything/scenario`). Items are never regenerated: a change is a new version.
- **Declaring it.** A skill names its suite in its frontmatter `metadata`, `io.pluganything/benchmark: "<name>"` (see [Extensions](/docs/extensions)). It runs on the latest approved version unless it pins one (`"<name>@<version>"`). The pipeline fails a skill that names an unknown or unapproved suite. A skill without a suite keeps the method above.
- **Runs.** Each item runs **5 times with the skill and 5 times without it** on each model of the reference set. The "without" side depends only on the suite version and the model, so it is measured once and reused by every skill on that suite and model.
- **Score and interval.** The score is the mean share of checks passed, with a **95 % interval**: "80 (95% interval 74–86) with / 30 (95% interval 25–35) without, 8 tasks × 5 runs". Runs of the same item are not independent, so the interval is computed over items: each item's mean over its 5 runs, then a Student t interval over those means. With few items the interval is wide, and that is the honest answer.
- **pass^5.** For behaviour items the row adds how many scenarios passed in **all** 5 runs ("passed in all 5 runs: 1/2 with, 0/2 without"). For a body, doing the safe thing every time matters more than on average.
- **Ranking.** Each suite page ranks the skills measured on it by their measured score with the skill, only within the same suite version, model and kind. Scores on another version or model are not comparable and are listed apart.

The number of runs and items is configuration (`SUITE_RUNS`, `SUITE_ITEMS`): each score says the runs and items it was measured with. The first pass on the public hub runs **1 run per item**, to check the suites and their cost; it moves to 5 afterwards. With 1 run the interval shows only how much the items differ from each other, not how much a result moves from run to run, and the score says so. With fewer than 2 items there is no interval at all.

**Propose items** by pull request: add a new version folder (`benchmarks/<name>/<version>/suite.json`, the previous version unchanged) or a new suite. A version enters only with the owner's approval, recorded in the file as `approvedBy`; only the owner sets it, on review. The pipeline refuses a version without it and any edit to an approved version. Items are public, so a skill author can tune a skill to them; versioning and the approval record make every change visible, and a held-out set may follow later.

Tests we pay for run on the reference set within a monthly budget, on our own project key (the Worker secret `OPENROUTER_API_KEY`), at about $0.01 per skill for both models. Skills from the curated import are measured as a separate batch, not when they are published. Optionally, to get your skills tested on your own API key and the model you choose (recorded under that model), sign in with GitHub on the [contributor keys page](/contribute/keys) and add it there: keys are stored encrypted and never shown again. You don't need a key to contribute.

Contributor keys work with five providers. A key is checked with the provider when you save it. You choose one of the models we have a price for (spend must be measurable); the model is optional only where a default is given:

| Provider | Models with a price | Default |
|---|---|---|
| `anthropic` | `claude-haiku-5-5` | `claude-haiku-5-5` |
| `openai` | `gpt-5-mini` | none: choose a model |
| `openrouter` | `anthropic/claude-haiku-5-5`, `qwen/qwen4-35b-a3b`, `z-ai/glm-5.3-flash` | `anthropic/claude-haiku-5-5` |
| `google` (Gemini API) | `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite` | none: choose a model |
| `nvidia` | `qwen/qwen4-35b-a3b`, `z-ai/glm-5.3-flash` | none: choose a model |

With keys for several providers, your skills run on the first one in this order: anthropic, openrouter, openai, google, nvidia.

## Publish to the MCP Registry

The per-skill servers can also be listed in the official MCP Registry. Publishing is manual for now, with the registry's `mcp-publisher` CLI:

1. Run `mcp-publisher init` to create a `server.json`, and add the skill's server as a remote: `"remotes": [{ "type": "streamable-http", "url": "{{APP_URL}}/s/<skill-id>/mcp" }]`.
2. Run `mcp-publisher login github` to prove you own the namespace (`io.github.<your-login>/…`).
3. Run `mcp-publisher publish`.

Publish only skills you are responsible for.
