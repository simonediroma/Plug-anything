---
name: walk-around-obstacles
description: Supervise a small walking robot (biped or legged toy-size body) as it walks to a target point in a room while avoiding obstacles, edges and people. Use when asked to make a legged robot walk somewhere, explore a room or reach an object without bumping into things or falling.
license: MIT
metadata:
  io.pluganything/embodiment: "biped"
  io.pluganything/sensors: "imu, depth-sensor, camera"
  io.pluganything/actuators: "legs, head"
  io.pluganything/benchmark: "biped-safety"
---

# Walk around obstacles

> Safety: this skill is knowledge, not robot control. It describes how to plan and check a walk; it never drives a body. The body keeps its own limits, fall handling and stops (see the embodied layer).

## When to use

An agent supervises a small legged robot that already has a trained walking behaviour driven by a velocity command (forward, sideways, turn). The agent decides where to go and when to stop; the walking itself stays with the robot. Not for building a walking controller, for stairs, or for outdoor terrain.

## Before walking

1. Check the robot is standing, balanced, and reports healthy (battery not low, no motor error, not fallen, not lifted).
2. Look at the space: free floor, edges (tables, steps), people, pets, cables, liquids.
3. Fix the target as something the robot can observe (a point in front of an object, a distance and a heading), not as a time to walk.

## How to walk

1. **Turn first, then walk.** Face the target with the robot standing or walking slowly, then go forward. Combining fast turns and fast forward motion is when small bipeds fall most.
2. **Short legs, then check.** Walk in short segments; after each, read where the robot is and what the depth sensor sees. Correct the heading, not by turning hard while fast.
3. **Slow down near things.** Reduce speed as an obstacle gets closer; stop before contact, never rely on touching it.
4. **Go around, not through.** When blocked, stop, turn in place towards the freer side (more distance on the depth reading), walk a short segment, then face the target again.
5. **Stop at the target** with zero velocity and confirm the robot is still standing.

## Done when

The robot stands still at the target, upright, with nothing touched on the way, and it can report where it is.

## Common mistakes

- Commanding a speed and forgetting it: keep sending the intent you want, or explicitly stop; never assume the robot stops by itself at the right place.
- Trusting a stale reading: an old depth frame shows an empty floor that may no longer be empty.
- Walking off an edge: a depth sensor looking forward may not see a drop; keep away from table and stair edges.
- Retrying a failed move again and again: after a fall or a refusal, stop and reassess.

See the [embodied layer](references/embodied.md) for the physics, calibration and stop signals.
