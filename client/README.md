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
- `--runs N` — runs per item of a benchmark suite, 1–20 (default 1, as the hub for now; it moves to 5 when the hub does).
- `--trust-env` — honour `HTTPS_PROXY`/`HTTP_PROXY`, `SSL_CERT_FILE` and `~/.netrc`. Off by default, so a netrc entry can never add credentials to the hub request. Turn it on behind a corporate proxy or a custom CA.

| Provider | Key variable | Endpoint |
|---|---|---|
| `anthropic` | `ANTHROPIC_API_KEY` | `api.anthropic.com` |
| `openai` | `OPENAI_API_KEY` | `api.openai.com` |
| `google` | `GEMINI_API_KEY` | `generativelanguage.googleapis.com` |
| `openrouter` | `OPENROUTER_API_KEY` | `openrouter.ai` |
| `nvidia` | `NVIDIA_API_KEY` | `integrate.api.nvidia.com` |

Keys are read from these variables only. They are never printed, logged or written to `--json`, and there is no option to pass one on the command line. A model whose key is missing is skipped with a message; a key that cannot be one (spaces, newlines, non-ASCII) is skipped as `invalid_key`, naming the variable but never the value.

Requests use the same parameters as the hub's runner: low effort on Anthropic (`output_config.effort`) and OpenAI (`reasoning_effort`).

## What it measures

For each model:

- **Tasks.** The first 3 text tasks in the skill's `evals/evals.json` (origin `author`), or, if the skill has none, 3 tasks the tested model writes from the skill (origin `generated-from-skill`). Generated tasks change from run to run, so their scores move too.
- **Benchmark suites.** A skill that names a suite (`io.pluganything/benchmark` in its frontmatter) is measured on that suite's text items instead, read from the hub (`/benchmarks/<name>/suite.json`), each run `--runs` times with and without the skill (origin `suite:<name>@<version>`). The score is the mean with a 95 % interval over items, computed as the hub does. Behaviour items need the hub's simulated world and are not run locally. With fewer than 2 text items there is no interval; with 1 run per item the interval shows the spread between items only. 10 items × 5 runs is 250 calls per model.
- **With / without.** Each task runs once with the skill (`SKILL.md` plus the `references/` files it links, up to 64 KiB) and once without. The score is the share of assertions passed, judged by the same model; an invalid judge reply is asked for once more.
- **Skill use.** The share of the skill's applicable steps the answer with the skill follows. It is shown next to the score and never changes it.
- **Tokens.** Input plus output tokens of the calls with and without the skill. Planning and judging calls are not counted.

You pay your provider for every call, judge calls included.

Exit codes: `0` at least one model ran, `1` no model ran or the hub could not be read, `2` the skill was refused or the arguments are invalid. A skill is refused for a digest or size mismatch, a malformed size or digest, an unsafe path, duplicate paths or paths that differ only in case, a path that is both a file and a directory, a hub response larger than the declared file allows, or the SEP-2640 limits of 512 files and 16 MiB.

## Trust

Skill content is third-party and untrusted. The client never executes it and never writes it to disk: verified bytes stay in memory, so no manifest path (`..`, absolute, a Windows drive letter or device name) can reach your filesystem. Skill text enters prompts only inside delimited blocks that tell the model it is untrusted data. The client talks to the hub and to the providers you chose, nothing else, with redirects off.

## Develop

```bash
cd client
pip install -e '.[test]'
python -m pytest
python -m build
```

## Release (maintainers)

`.github/workflows/client-release.yml` publishes to PyPI with trusted publishing when a `client-v<version>` tag matching `pyproject.toml` is pushed. Owner setup, once, before the first tag:

1. Create the PyPI project `pluganything-client` and add a trusted publisher: this repository, workflow `client-release.yml`, environment `pypi`.
2. In GitHub → Settings → Environments → `pypi`: add a required reviewer, and a deployment rule that allows only tags matching `client-v*`.
3. In GitHub → Settings → Rules: add a tag ruleset for `client-v*` so only maintainers can create, move or delete those tags.
4. Push `client-v0.1.0` from a commit on `main`.

`pypa/gh-action-pypi-publish@release/v1` follows a moving branch, like the other actions here follow major tags; pin a commit if you prefer.

License: MIT.
