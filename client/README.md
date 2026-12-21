# pluganything-client

Test a [Plug-Anything](https://pluganything.com) skill on the model you use, with your own API keys, on your own machine. No account needed.

The client downloads one skill version from a hub over MCP (SEP-2640), checks every file against the manifest digests, then runs the hub's test method on each model you name: the same tasks with and without the skill, scored by an assertion judge.

**Results stay local.** Nothing is sent to the hub, and a local result is never shown there as a score. The hub's own scores are measured on its reference models; yours are measured on yours.

## Install

```bash
pip install pluganything-client
```

Python 3.11 or later.

## Use

```bash
export ANTHROPIC_API_KEY=...   # only the providers you test need a key
pluganything-client test cooking/fry-an-egg --model anthropic:claude-haiku-5-5 --model openai:gpt-5-mini
```

Options:

- `--model provider:model` — repeatable. The model name is written as the provider writes it (`nvidia:meta/llama-3.3-70b-instruct`, `openrouter:anthropic/claude-haiku-5-5`).
- `--hub URL` — another hub, such as a company instance (default `https://pluganything.com`). HTTPS only; `http://localhost` for a local hub.
- `--json FILE` — also write the results to a local file.

| Provider | Key variable | Endpoint |
|---|---|---|
| `anthropic` | `ANTHROPIC_API_KEY` | `api.anthropic.com` |
| `openai` | `OPENAI_API_KEY` | `api.openai.com` |
| `google` | `GEMINI_API_KEY` | `generativelanguage.googleapis.com` |
| `openrouter` | `OPENROUTER_API_KEY` | `openrouter.ai` |
| `nvidia` | `NVIDIA_API_KEY` | `integrate.api.nvidia.com` |

Keys are read from these variables only. They are never printed, logged or written to `--json`, and there is no option to pass one on the command line. A model whose key is missing is skipped with a message.

## What it measures

For each model:

- **Tasks.** The first 3 text tasks in the skill's `evals/evals.json` (origin `author`), or, if the skill has none, 3 tasks the tested model writes from the skill (origin `generated-from-skill`). Generated tasks change from run to run, so their scores move too.
- **With / without.** Each task runs once with the skill (`SKILL.md` plus the `references/` files it links, up to 64 KiB) and once without. The score is the share of assertions passed, judged by the same model; an invalid judge reply is asked for once more.
- **Skill use.** The share of the skill's applicable steps the answer with the skill follows. It is shown next to the score and never changes it.
- **Tokens.** Input plus output tokens of the calls with and without the skill. Planning and judging calls are not counted.

You pay your provider for every call, judge calls included.

Exit codes: `0` at least one model ran, `1` no model ran or the hub could not be read, `2` the skill was refused (a digest or size mismatch, an unsafe path, or over the SEP-2640 limits of 512 files and 16 MiB) or the arguments are invalid.

## Trust

Skill content is third-party and untrusted. The client never executes it: files go to a temporary directory that is deleted after the run, and paths that leave it (`..`, absolute paths, symlinks) are refused. Skill text enters prompts only inside delimited blocks that tell the model it is untrusted data. The client talks to the hub and to the providers you chose, nothing else.

## Develop

```bash
cd client
pip install -e '.[test]'
python -m pytest
python -m build
```

License: MIT.
