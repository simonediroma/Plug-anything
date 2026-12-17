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

Hosts that do not know the extension ignore it and still get the cognitive skill.

## `io.pluganything/origin`

Status: declared proposal — not part of SEP-2640.

The hub at `{{APP_URL}}/mcp` also serves every skill over SEP-2640, proxying each skill's own server. So that a host can tell where a proxied skill comes from, each skill entry the hub returns from `skills/list` and `skills/get` carries the URL of its dedicated server.

### How to use it

Read the field from a hub skill entry:

```json
{ "_meta": { "io.pluganything/origin": { "serverUrl": "{{APP_URL}}/s/<skill-id>/mcp" } } }
```

To install that skill on its own, add `serverUrl` to your host as a remote MCP server (the same URL `search` and `fetch` return as `installUrl`). Hosts that do not know the extension ignore it; the skill entry is otherwise a standard SEP-2640 entry.
