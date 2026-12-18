# Declared extensions

Plug-Anything uses only existing standards: Agent Skills, MCP, SEP-2640, the MCP Registry and the OpenAI MCP `search`/`fetch` shape. Where we need more, we use the extension points those standards already provide, under our namespace `io.pluganything/*`, and declare each one here as a proposal. Nothing outside this list is a Plug-Anything field.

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

The measured score of an embodied skill comes from the same text test as every other skill (see [Contribute](/docs/contribute)): it measures what an agent knows and plans with the skill, not how a body performs, and `references/embodied.md` is not part of it.

## `io.pluganything/origin`

Status: declared proposal — not part of SEP-2640.

The hub at `{{APP_URL}}/mcp` also serves every skill over SEP-2640, proxying each skill's own server. So that a host can tell where a proxied skill comes from, each skill entry the hub returns from `skills/list` and `skills/get` carries the URL of its dedicated server.

### How to use it

Read the field from a hub skill entry:

```json
{ "_meta": { "io.pluganything/origin": { "serverUrl": "{{APP_URL}}/s/<skill-id>/mcp" } } }
```

To install that skill on its own, add `serverUrl` to your host as a remote MCP server (the same URL `search` and `fetch` return as `installUrl`). Hosts that do not know the extension ignore it; the skill entry is otherwise a standard SEP-2640 entry.
