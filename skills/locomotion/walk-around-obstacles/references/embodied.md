# Walk around obstacles — embodied layer

> **Disclaimer: this file is knowledge, not robot control.** It describes goals, physics and checks for a body to translate into its own primitives. It sends no commands and guarantees nothing about any device; it has not been tested on a robot or in a simulator. Every number below is an example measured under stated conditions, never a setting to copy.

Body classes it was written for: a small biped (about the size of a toy, light enough to fall without harm to people) with a trained walking behaviour driven by a velocity intent (forward, sideways, turn), an IMU on the trunk, a forward-looking depth sensor and a camera on a movable head.

## Goal and end state

- **Goal:** move from the current position to a target point on the same floor without contact, fall or drop.
- **Observable end state:** velocity intent at zero; the body upright (trunk tilt small, as at the start); the target within the distance the task asked for; no object moved by the robot.
- **Intermediate states to verify:** healthy and standing → facing the target → each segment ends with the obstacle reading clear ahead → stopped at the target.

## Physical principles

- **Balance while walking.** A walking biped is stable only on average: its centre of mass leaves the support area at each step and is caught by the next. Anything that disturbs the step (a fast turn, a sudden speed change, a slope, a slippery or soft floor) can make the next step miss.
- **Speed and stopping distance.** The faster the body moves, the more distance it needs to stop, and the less time the sensor has to see what is ahead. Speed must shrink as obstacles get closer.
- **Turning.** Turning while walking fast loads the outer leg and shifts the centre of mass sideways; small bipeds fall most often in fast combined turns.
- **Sensor field of view.** A forward depth sensor has a narrow cone and a minimum range: objects to the side, very close, very low (cables) or below the floor level (an edge) can be invisible to it. The head can be moved to look, at the cost of a moment of attention.
- **Staleness.** A reading describes the world at the moment it was taken; a moving robot and moving people make old readings wrong.
- **Odometry drift.** Position estimated from steps drifts on every floor; it is reliable for short segments, not for long walks.

## Calibration

Calibrate on the actual body, floor and room, each time:

1. **Speed:** start well below the body's top walking speed; increase only while each segment stays straight and the trunk tilt stays steady. Lower it on smooth, soft or uneven floors.
2. **Stop distance:** walk towards a soft, harmless obstacle at the chosen speed, send a stop when the depth reading crosses a candidate distance, and measure where the body actually stops. Keep the smallest distance that always leaves a gap, plus a margin.
3. **Slow-down distance:** start reducing speed where the stop distance plus one or two strides still remains.
4. **Turn rate:** turn in place at increasing rates while watching the trunk tilt; keep a rate clearly below the first wobble.
5. **Segment length:** shorten segments until the odometry error at the end of a segment is small compared with the margin to obstacles.

## Stop signals

Send a zero velocity intent, stop the task and ask a human when:

- the body reports a fall, a lift (picked up), a motor error or a low battery;
- the trunk tilt grows or oscillates beyond what the calibration showed as normal;
- the depth reading is closer than the stop distance, or the reading is stale or missing;
- a person, a child or an animal enters the path or comes close;
- the floor ends, changes (wet, slope, carpet edge) or the robot is near a table or stair edge;
- a move is refused, or the robot did not reach the expected state after a segment, twice in a row.

## Safety constraints

- Never walk the robot on a table or any raised surface without a barrier; a drop can break it.
- Keep it away from liquids, stairs, heaters and cables.
- With children or pets around, walk slowly and keep a human able to pick it up.
- The supervising agent must be able to stop the robot at any time; if its link to the robot drops, the robot should stop by itself (many bodies have a "deadman" that zeroes velocity when intents stop arriving: check that it is on).
- A stop command that only zeroes velocity is not an emergency power cut: know how the body cuts motor power, and that it then collapses.
- After a fall, let the body's own recovery run; do not command walking until it reports standing and healthy.

## Examples with real values

Starting points only, each valid only under its conditions:

| Quantity | Example value | Conditions | Source |
|---|---|---|---|
| Gamepad default walking speed | 0.3 m/s forward, 1.5 rad/s turn | Pollen Robotics Microduck (25 cm biped, about 800 g), its default pad driving | [Microduck autonomous design](https://github.com/pollen-robotics/microduck/blob/main/docs/design/autonomous.md) |
| Obstacle reaction and stop distances | react at 0.45 m, stop at 0.15 m | Microduck's own autonomous mode, 8×8 depth sensor on the head at 15 Hz; readings older than 1.5 s ignored | [Microduck autonomous design](https://github.com/pollen-robotics/microduck/blob/main/docs/design/autonomous.md) |
| Slowest useful forward speed | 0.15 m/s | Microduck autonomous mode; below it the walk does not advance reliably | [Microduck autonomous design](https://github.com/pollen-robotics/microduck/blob/main/docs/design/autonomous.md) |

On a different body, repeat the calibration: these values come from one robot's own tuning, not from a test of this skill.
