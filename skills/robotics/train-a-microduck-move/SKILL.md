---
name: train-a-microduck-move
description: Turn an embodied skill (one with references/embodied.md, such as a kung-fu stance) into a new trained move for the Pollen Robotics Microduck biped, by writing a task in the microduck_rl training repo, training it in MuJoCo simulation, publishing the ONNX policy and installing it on the robot. Use when asked to teach Microduck a new move, pose or trick, or to convert a Plug-Anything embodied skill into a reinforcement learning task.
license: MIT
metadata:
  io.pluganything/benchmark: "robot-coding"
---

# Train a Microduck move from an embodied skill

> This skill is knowledge for a coding agent. It never drives the robot: training runs in simulation, and only the owner installs and runs a policy on a real Microduck.

## When to use

The user wants Microduck to learn a move it does not have (a stance, a pose, a short trick) and has a description of it, ideally a Plug-Anything skill with `references/embodied.md`. Microduck's moves are reinforcement learning policies trained in MuJoCo with the `pollen-robotics/microduck_rl` repo, exported to ONNX and installed on the robot. A text skill becomes a move only through this training.

Not for driving the robot live (that needs a bridge to its JSON-RPC API), and not for moves that need new hardware.

## Before writing code

1. Clone `pollen-robotics/microduck_rl` and check out its default branch (`develop` at the time of writing; `main` was older and had one joint less). Read its `AGENTS.md` in full: where it disagrees with this skill, the repo wins.
2. Read the embodied skill: `SKILL.md`, then `references/embodied.md`.
3. Check the move fits the body. Microduck is a small duck-shaped biped: per leg hip_yaw, hip_roll, hip_pitch, knee, ankle; plus neck, head and mouth. Look up the joint ranges in the robot model (`src/mjlab_microduck/robot/microduck/*.xml`, in radians) and confirm the target pose is reachable: hip_roll, for example, opens only about ±22°. If a human-shaped skill asks for something the body cannot do (arms, a very wide stance), tell the user what you will adapt before going on.
4. Ask the user before anything that costs money or uses their accounts: GPU time, Hugging Face Jobs, Weights & Biases, uploads.

## Steps

1. **Pick the template.** Classify the move (see [mapping](references/mapping.md)): a pose held or reached once → the stand-up family; a commanded two-state move → sit/stand; locomotion → velocity; a dynamic trick → roulade.
2. **Translate the embodied layer** into a task config with the [mapping](references/mapping.md): goal and end state → one fixed target pose with its rewards; physical principles → penalties; calibration → randomization and curriculum; stop signals → terminations; safety → penalties and the return to a safe pose.
3. **Check the target is a stable equilibrium** in simulation before any training: hold its control targets for a few seconds from noisy starts and check the trunk tilt stays small. If it does not hold, change the pose, not the rewards.
4. **Write the config test and run a smoke training** with few environments and a handful of iterations. Never start a long run without it.
5. **Train** locally on a CUDA GPU or on Hugging Face Jobs, after the user agreed to the cost. Watch that every penalty term stays non-positive in the logs.
6. **Evaluate in simulation**: the end state from the embodied skill is reached, no fall, no joint at its limit, no hard impact. Report the numbers, not an impression.
7. **Export and publish** with the repo's own scripts (never hand-convert a checkpoint), as an `episodic` policy with a duration and a return to a safe pose.
8. **Hand over installation to the owner** with the exact commands ([commands](references/commands.md)), and the safety steps: soft floor, free space, a hand ready to lift the robot, first run in the web or local simulator.

## Done when

- The task is registered, its config test passes, and the smoke training ran.
- A trained policy reaches the end state of the embodied skill in simulation, with the evaluation numbers reported.
- The owner has the publish and install commands and the safety checklist; nothing ran on the robot without them.

## Common mistakes

- Treating the text skill as robot instructions: the skill describes a goal, the robot only runs trained policies.
- Copying human values (angles, widths, times) onto a 25 cm duck: derive the target from the body's own ranges.
- Keyframe or waypoint trajectories for a pose: use a single fixed target from the start.
- Positive rewards that can be gained in a bad state (fallen, at a joint limit), or large one-off bonuses: the policy learns to exploit them.
- Skipping the equilibrium check, then trying to fix an unstable pose with rewards.
- Hardcoding observation or joint indices: import them from the repo's layout module.
