# Kung-fu basics — embodied layer (ma bu)

> **Disclaimer: this file is knowledge, not robot control.** It describes goals, physics and checks for a body to translate into its own primitives. It sends no commands and guarantees nothing about any device; it has not been tested on a robot or in a simulator. It gives no fixed joint angles, torques or times: every body calibrates its own.

Body classes it was written for: a legged humanoid with two feet, sensing its orientation (IMU), joint positions and the load under each foot.

## Goal and end state

- **Goal:** enter the horse stance from standing, hold it, and return to standing.
- **Observable end state while holding:** both feet flat and fully loaded, wider apart than the hips; knees bent and pointing the same way as the feet; torso upright; the centre of pressure stays well inside the support area and steady.
- **End of the task:** standing again, balanced, with no fall and no joint at its limit.

## Physical principles

- **Balance.** The body is stable while the projection of its centre of mass stays inside the base of support formed by the two feet. Widening the feet enlarges the base; lowering the hips lowers the centre of mass. See [physics](physics.md).
- **Strength cost.** Going lower loads the knees and hips more. Depth is limited by the body's joint torque and heat limits, not by the shape of the stance.
- **Alignment.** Loads are safest with the knee moving over the foot; a knee collapsing inwards adds twist to the joint.
- **Slow transitions.** Lowering and rising shift the centre of mass; doing it slowly keeps it inside the base the whole time.

## Calibration

1. **Width:** step one foot out in small increments while standing; stop widening when the feet still grip without sliding and the body can bend its knees without the feet rolling. Floor friction decides how wide is safe.
2. **Depth:** lower the hips in small steps; after each step, check that the load is even on both feet, the torso is upright and joint loads are within the body's own limits. Stop one step before any limit is reached.
3. **Hold:** hold while the readings stay steady; drifting centre of pressure, rising joint temperature or growing tremor mean the hold is long enough.
4. Repeat calibration on every new floor and after any change of footwear or payload.

## Stop signals

Rise slowly to standing, or stop and ask a human, when:

- the centre of pressure approaches the edge of either foot or a foot starts to slide;
- the torso tilts beyond what the body can recover from;
- any joint approaches its torque, position or temperature limit;
- a sensor the balance depends on stops giving readings;
- a person or object enters the space the legs or arms occupy.

## Safety constraints

- Practise on a dry, flat, non-slip floor with clear space around the body.
- Keep people out of reach of the limbs while moving; stop if someone enters.
- Prefer a controlled return to standing (or a protective fall procedure, if the body has one) over fighting to hold a lost balance.
- No strikes or contact with people: this skill covers stances only.

## Examples with real values

This skill deliberately has no numeric parameters: width, depth and hold time depend on the body and the floor and come from calibration. A description of the stance as practised by people (wide feet, bent knees, upright torso) is in [Horse stance](https://en.wikipedia.org/wiki/Horse_stance) and [Wushu stances](https://en.wikipedia.org/wiki/Wushu_stances); the balance condition is described in [Balance (ability)](https://en.wikipedia.org/wiki/Balance_(ability)).
