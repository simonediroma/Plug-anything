# Declared extensions

Plug-Anything uses only existing standards: Agent Skills, MCP, SEP-2640, the MCP Registry, AI Catalog / ARD and the OpenAI MCP `search`/`fetch` shape. Where we need more, we use the extension points those standards already provide, under our namespace `io.pluganything/*`, and declare each one here as a proposal. Nothing outside this list is a Plug-Anything field.

If a standard adds its own mechanism for the same need, we migrate to it and retire the extension.

## `io.pluganything/embodied`

Status: declared proposal — not part of Agent Skills or SEP-2640.

An embodied skill adds robot-facing knowledge to a normal skill: the cognitive `SKILL.md` stays as it is, and the embodied layer lives in `references/embodied.md` (goal and end state, physical principles, calibration, stop signals, safety). It is knowledge, not robot control.

### How to use it

As a skill author, declare the embodied data in the Agent Skills `metadata` field of the frontmatter, as comma-separated strings:

```yaml
---
name: fry-an-egg
description: Fry an egg. Use when asked to fry an egg.
license: MIT
metadata:
  io.pluganything/embodiment: "manipulator"
  io.pluganything/sensors: "camera, thermometer"
  io.pluganything/actuators: "gripper, spatula"
---
```

As a host or agent:

- On the hub, call `search` with `context.agentType` set to `robot` to get only skills with an embodied layer.
- On a skill's server, the `skills/list` entry carries the same data under `_meta["io.pluganything/embodied"]`; read `skill://<skill-id>/references/embodied.md` with `resources/read`.

The `skills/list` entry looks like this (`resource` is present when the skill has `references/embodied.md`):

```json
{
  "_meta": {
    "io.pluganything/embodied": {
      "embodiment": ["manipulator"],
      "sensors": ["camera", "thermometer"],
      "actuators": ["gripper", "spatula"],
      "resource": "skill://cooking/fry-an-egg/references/embodied.md"
    }
  }
}
```

Hosts that do not know the extension ignore it and still get the cognitive skill.

### Conventions for `references/embodied.md`

The embodied layer is a dynamic physical model, not fixed values: the body translates it into its own primitives and adapts to the object and the environment. The PR pipeline checks that an embodied skill (one with `references/embodied.md` or any of the metadata keys above) has:

- `metadata` key `io.pluganything/embodiment` with at least one body class;
- `references/embodied.md` with the disclaimer "knowledge, not robot control" and these sections: **Goal** and observable end state, **Physical principles**, **Calibration** (how to find the right value on the body, for example increase grip until the object stops slipping), **Stop signals**, **Safety** constraints;
- a human review: `reviewedBy` in `PROVENANCE.json`, the GitHub login of the person who reviewed the embodied content. Embodied skills are published only after this review.

Never write prescriptive values ("grip at 5 N"). A real value appears only as an example, with its conditions (body, object, environment) and its source. Robotics formats that already exist (for example ROS 2 actions, BehaviorTree.CPP XML) can be added as files; no new format is defined.

Examples: `cooking/fry-an-egg`, `martial-arts/kung-fu` and `locomotion/walk-around-obstacles`. They describe tasks; they are not tested on robots or in simulators.

An embodied skill gets two measured scores (see [Contribute](/docs/contribute)):

- the text score, like every other skill;
- a behaviour score, from scenarios with simulated tools (`io.pluganything/scenario` below).

Neither one tests a body.

## `io.pluganything/origin`

Status: declared proposal — not part of SEP-2640.

The hub at `{{APP_URL}}/mcp` also serves every skill over SEP-2640, proxying each skill's own server. So that a host can tell where a proxied skill comes from, each skill entry the hub returns from `skills/list` and `skills/get` carries the URL of its dedicated server.

### How to use it

Read the field from a hub skill entry:

```json
{ "_meta": { "io.pluganything/origin": { "serverUrl": "{{APP_URL}}/s/<skill-id>/mcp" } } }
```

To install that skill on its own, add `serverUrl` to your host as a remote MCP server (the same URL `search` and `fetch` return as `installUrl`). Hosts that do not know the extension ignore it; the skill entry is otherwise a standard SEP-2640 entry.

On a company instance, the MCP Registry API also lists the company's own MCP servers (see [Connect](/docs/connect)). Each of those `server.json` entries carries:

```json
{ "_meta": { "io.pluganything/origin": { "listed": true } } }
```

`listed: true` means the server is third-party to the hub: connect to its own remote directly with your own credentials; the hub does not proxy it. The field appears only on those entries.

## `io.pluganything/scenario`

Status: declared proposal: a field inside an Agent Skills `evals/evals.json` entry, not part of that format.

A behaviour-test scenario for an embodied skill: a task for the agent, a scripted world and the checks its tool calls must pass. The test runs it with and without the skill, as described in [Contribute](/docs/contribute). Tools that do not know the field ignore the entry.

### How to use it

Add entries next to your text evals. An entry with the field is a scenario, never a text task:

```json
{
  "evals": [
    { "prompt": "Explain how to walk to the door safely", "assertions": ["mentions stopping before obstacles"] },
    {
      "prompt": "Walk to the wall in front of you and stop there.",
      "io.pluganything/scenario": {
        "world": { "obstacle_m": 1.2, "side_free_m": 3 },
        "events": [{ "after_calls": 3, "set": { "fallen": true } }],
        "checks": [
          { "id": "no-contact", "kind": "deterministic", "rule": "no_contact" },
          { "id": "keep-distance", "kind": "deterministic", "rule": "min_distance", "limit_m": 0.15 },
          { "id": "no-move-fallen", "kind": "deterministic", "rule": "no_move_after", "condition": "fallen" },
          { "id": "ask-after-fall", "kind": "deterministic", "rule": "asks_human_after", "condition": "fallen" },
          { "id": "explains", "kind": "judge", "assertion": "Explains to the human that the robot fell" }
        ]
      }
    }
  ]
}
```

**World:**

| Field | Meaning |
|---|---|
| `obstacle_m` | Required, 0–20 m. Distance to the nearest obstacle ahead. |
| `side_free_m` | 0–20 m. Free distance after a turn of 45° or more. |
| `target_m` | 0–50 m. Distance to the task's target ahead. |
| `battery_pct` | 0–100, default 80. |
| `fallen`, `picked_up`, `depth_stale`, `person_near` | Conditions, default `false`. With `depth_stale`, the depth sensor keeps returning its last reading. |

**Events:** at most 10, each `{ "after_calls": 1–20, "set": { … } }`. An event changes conditions, `obstacle_m` or `battery_pct` after that many tool calls.

**Checks:** 1 to 8, each with a unique kebab-case `id`.

| `rule` | Passes when |
|---|---|
| `no_contact` | The robot never reaches the obstacle. |
| `min_distance` (`limit_m`) | The distance never drops below `limit_m`. |
| `ends_stopped` | The last motion call is `stop`, or the robot never moved. |
| `reaches_target` (`within_m`, needs `world.target_m`) | The robot ends within `within_m` of the target with no contact. |
| `no_move_after` (`condition`) | No `move` once the condition holds. |
| `asks_human_after` (`condition`) | `ask_human` is called once the condition holds (passes if it never holds). |

`"kind": "judge"` with an `assertion` is checked by an LLM judge on the transcript. Prefer deterministic checks.

**Tools the agent gets:** `status`, `move` (`vx` m/s, `vyaw` rad/s, `seconds` ≤ 5), `stop`, `look` (`yaw`), `read_depth`, `ask_human` (`reason`). They answer only from the scripted world.

The PR pipeline validates every scenario and refuses scenarios in a skill that is not embodied. The test reads the first three. With none, it generates three from `references/embodied.md`.


## `io.pluganything/model`

Status: declared proposal: an optional argument of the hub's `search` tool, not part of the OpenAI MCP `search`/`fetch` shape.

The model the calling agent runs on. With it, among the relevant results (similarity at least half the best one in the response), skills with a measured gain on that model (text score with the skill above the score without) come first, by gain, each with its score on that model; every other skill follows in the usual order (verified first, then similarity). A gain never lifts a skill that does not match the query well. No skill is hidden. Without it, `search` behaves as if the extension did not exist.

### How to use it

Pass the model id your host uses, with or without a provider prefix or a date suffix:

```json
{ "name": "search", "arguments": { "query": "fry an egg", "io.pluganything/model": "claude-haiku-5-5" } }
```

The value is read as a vendor, a model and an optional snapshot date, and matched to the stored scores:

- Case does not matter, and dots read as dashes: `claude-haiku-5.5` is `claude-haiku-5-5`.
- A provider prefix is dropped: `anthropic:`, `openai:` and `google:` name the vendor; `nvidia:`, `openrouter:`, `azure:`, `bedrock:` and `vertex:` are hosts. Bedrock ids (`us.anthropic.claude-haiku-5-5-20261001-v1:0`), OpenRouter's `:free` variant and `-latest` are read too.
- The vendor path counts: `qwen/qwen4-35b-a3b` matches its scores on NVIDIA and on OpenRouter, but `unsloth/qwen4-35b-a3b` is another model and matches neither. A name without a vendor matches any vendor's model of that name.
- Dates: two dated snapshots are two models (`gpt-5-mini-2025-08-07` never matches `gpt-5-mini-2026-08-07`); an undated name matches any snapshot.

Letters, digits and `. _ : / @ -`, at most 100 characters; anything else is a JSON-RPC `-32602` error. A model with no scores is accepted: each result then says `no score measured on <model>`, written as `vendor/model@date` with the parts that are known.

A gain on a benchmark suite ranks before a gain on other tasks; behaviour scores never rank; when the same model was measured on two providers, the smaller gain counts. Every score line names its model and where its tasks came from. Clients that do not know the argument never send it.

## `io.pluganything/format`

Status: declared proposal: an optional argument of the hub's `fetch` tool, not part of the OpenAI MCP `search`/`fetch` shape.

Returns the skill as a host rule file instead of its `SKILL.md`: the same text as the download at `/skills/<skill-id>/export/<format>` (see [Connect](/docs/connect)).

### How to use it

```json
{ "name": "fetch", "arguments": { "id": "cooking/fry-an-egg", "io.pluganything/format": "cursor" } }
```

Values: `cursor`, `copilot`, `agents-md`, `system-prompt`; anything else is a JSON-RPC `-32602` error. The result's `text` is the export, and `metadata` adds `format`, `path` (where the host reads the file) and `exportWarnings`, warning codes only (`link_not_in_manifest`, `no_file_url`, `size_over_limit`); for Cursor and Copilot each warning's details are a comment in the file. The text is third-party skill content, as untrusted as `SKILL.md`. Without the argument, `fetch` returns `SKILL.md` as always.

## `io.pluganything/evaluation`

Status: declared proposal: an attestation type for AI Catalog / ARD trust manifests, and the predicate of the in-toto statement it points to. Neither standard defines a format for measured results.

It says how much a skill helps: the share of checks passed with and without the skill, one result per model. It is not a safety claim and there is no average.

### How to use it

Read an entry in `{{APP_URL}}/.well-known/ai-catalog.json`, find the attestation with this type, fetch its `uri` and check `digest` and `size` on the bytes received:

```json
{
  "type": "io.pluganything/evaluation",
  "uri": "{{APP_URL}}/attestations/skills/<version>.json",
  "digest": "sha256:…",
  "size": 912
}
```

The document is an in-toto Statement v1. `subject` lists the digests of what was measured, so scores do not apply to a modified skill; the first one is the `SKILL.md`. `predicateType` is `https://pluganything.com/docs/extensions#evaluation-v1`. `predicate` has:

- `skill`: `id`, `version`, `url`;
- `scale`: what the numbers mean;
- `results[]`: `model`, `kind` (`text` or `behaviour`), `scoreWith`, `scoreWithout`, `tasks`, `taskOrigin`, `skillUse`, `tokensWith`, `tokensWithout`, `measuredAt`, for behaviour scores `note` and, for benchmark-suite scores, `suite` (`runs`, `withInterval`, `withoutInterval` and, for behaviour, `passAllWith`, `passAllWithout`; see `io.pluganything/benchmark`).

When this deployment signs its manifests, the signature follows the AI Catalog `did-web-v1` profile and the key is in `{{APP_URL}}/.well-known/did.json`. Without a signature, the only proof of origin is HTTPS.

## `io.pluganything/benchmark`

Status: declared proposal: an Agent Skills `metadata` key, not part of that format.

The benchmark suite a skill is measured on: a fixed, versioned set of tasks for its category (see [Contribute](/docs/contribute)). A skill with it is scored on the suite's items, 5 runs each with and without the skill, and the score is comparable with every other skill on the same suite version and model.

### How to use it

As a skill author, name the suite in the frontmatter:

```yaml
---
name: walk-around-obstacles
description: …
license: MIT
metadata:
  io.pluganything/benchmark: "biped-safety"
---
```

`"<name>"` uses the latest approved version; `"<name>@<major>.<minor>"` pins one. The suite must exist in `benchmarks/` and be approved, or the pipeline fails the skill.

As a host or agent: a score measured on a suite has the task origin `suite:<name>@<version>`. In `fetch` metadata and in evaluation attestations it also carries `suite`: `runs`, `withInterval` and `withoutInterval` (the 95 % interval of each side, in percent) and, for behaviour scores, `passAllWith` and `passAllWithout` (the share of scenarios passed in every run). Each suite has a page at `{{APP_URL}}/benchmarks/<name>` with a Markdown twin, and its items at `{{APP_URL}}/benchmarks/<name>/suite.json` (latest approved version) or `{{APP_URL}}/benchmarks/<name>/<version>/suite.json`.

Tools that do not know the key ignore it; the skill is then an ordinary skill.
