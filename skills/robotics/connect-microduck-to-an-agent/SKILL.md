---
name: connect-microduck-to-an-agent
description: Build and verify a local MCP server (a "bridge") that lets an AI agent drive a Pollen Robotics Microduck through its JSON-RPC daemon, then translate a Plug-Anything embodied skill into safe use of the bridge's tools and check it step by step, from a fake world to duck-sim to the real robot. Use when asked to connect Microduck to Claude or another agent, to make an embodied skill run on Microduck, or to test such a setup safely.
license: MIT
metadata:
  io.pluganything/benchmark: "robot-coding"
---

# Connect Microduck to an agent

> This skill is knowledge for a coding agent and its human. It does not drive a robot by itself: it explains how to build, limit and test a bridge that the owner runs on their own machine and robot. Plug-Anything does not host or run any bridge.

## When to use

The user has a Microduck (or only the duck-sim simulator) and wants an agent to act on it, usually by following an embodied skill such as `locomotion/walk-around-obstacles`. The agent gets two MCP servers: the Plug-Anything hub for knowledge, and a local bridge for actions.

Not for training new moves (see `robotics/train-a-microduck-move`), and not for any other robot without re-checking its API.

## Before writing code

1. Read the robot's own docs at the version you will run, in `pollen-robotics/microduck`: `docs/design/architecture.md`, `docs/robot/cheatsheet.md`, `docs/robot/simulation.md`. They win over this skill where they differ.
2. Read [robot API](references/robot-api.md): the calls, the socket paths and the facts the bridge must respect (deadman, stop vs. relax, falls, Bluetooth limits).
3. Decide where the bridge runs: on the robot itself, or on a laptop that reaches the robot's daemon over the network (ssh). Bluetooth cannot carry continuous motion commands.
4. Agree the limits with the user before coding: top speed, longest single move, and who can stop the robot by hand.

## Steps

1. **Build the bridge** as a small local MCP server over stdio, with a handful of tools and hard limits inside it, not in the prompt. Follow [bridge design](references/bridge-design.md).
2. **Translate the embodied skill** into how the agent uses those tools: goal → what "done" looks like in tool results; stop signals → when to call `stop` and `ask_human`; calibration → values found on this robot, never copied; safety → limits the bridge enforces. See [from embodied to tools](references/from-embodied-to-tools.md).
3. **Verify in order, never skipping a level** ([verification](references/verification.md)): unit tests on a fake socket → duck-sim → deadman test → real robot on a soft floor with a person ready to lift it.
4. **Hand over** to the user: how to start and stop the bridge, the limits it enforces, what was verified at which level, and what was not.

## Done when

- The bridge exposes its tools, enforces its limits, and stops the robot on its own when the agent goes quiet, errs, or the robot falls or is lifted.
- The embodied skill's stop signals are mapped to tool calls the agent makes, and the user has seen that mapping.
- Each verification level passed is recorded with its evidence, and the levels not yet run are listed as such.

## Common mistakes

- Sending `robot.move` once and expecting the robot to keep walking: the daemon zeroes velocity when intents stop arriving, so the bridge must resend while a move lasts.
- Treating `robot.stop` as an emergency stop: it zeroes velocity and keeps the robot standing. Cutting torque (`robot.relax`) makes it collapse.
- Putting speed limits in the agent's instructions instead of in the bridge: an agent can ignore a sentence, not a clamp.
- Leaving the onboard autonomous mode on: it competes with the bridge for the motion commands.
- Trusting duck-sim for walking quality: it validates the interface and safety logic; walking in the simulator is weaker than on the robot.
- Driving the real robot before the deadman test passes.
