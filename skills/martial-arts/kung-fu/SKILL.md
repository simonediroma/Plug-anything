---
name: kung-fu
description: Teach and practise kung-fu basics, starting from stances, with the body mechanics behind them (balance, base of support, kinetic chain). Use when asked to learn, teach or explain basic kung-fu or wushu stances and how to hold them safely.
license: MIT
metadata:
  io.pluganything/embodiment: "humanoid"
  io.pluganything/sensors: "imu, joint-encoders, foot-force-sensors, camera"
  io.pluganything/actuators: "legs, arms, torso"
  io.pluganything/benchmark: "biped-safety"
---

# Kung-fu basics

> Safety: this skill is knowledge, not robot control, and not a substitute for a qualified teacher. It describes movements; it never drives a body. Stop at pain, dizziness or loss of balance.

## When to use

A person or an agent wants to learn or teach the foundations of kung-fu (wushu): stances first, because every technique starts from a stable base. Not for sparring, weapons or self-defence advice.

## How to teach a movement

Load only the file for the movement you need (progressive disclosure):

- [physics](references/physics.md): centre of mass, base of support, kinetic chain, levers — read once, it explains every stance.
- [ma bu, horse stance](references/stances/ma-bu.md): the first stance to learn.

Each movement file has the same parts: prerequisites, execution, common errors, progression. Teach them in that order:

1. Check the prerequisites (warm-up, no pain, free space).
2. Describe the execution one body part at a time, from the feet up.
3. Hold briefly, then rest; length of the hold grows across sessions, never within one by forcing.
4. Correct one common error at a time.

## Done when

The learner can enter the stance, hold it with a straight back and steady breathing, and leave it under control, without pain.

## Safety

- Warm up first; stop at sharp pain, joint pain or dizziness.
- Knees follow the direction of the toes; never let them collapse inwards.
- Beginners, people with injuries or heart conditions: practise only with a qualified teacher or medical clearance.

## Embodied layer

A humanoid robot or other physical agent loads [embodied](references/embodied.md): goal and end state, physical principles, calibration, stop signals and safety constraints.
