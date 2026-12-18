# From embodied.md to a microduck_rl task

How each section of a Plug-Anything embodied layer becomes part of a training task. Names of files and functions are those of `pollen-robotics/microduck_rl` when this was written; check them against the repo.

## Choose the template

| Kind of move | Template family | Policy kind |
|---|---|---|
| Reach a pose once and hold it (a stance) | stand-up (`microduck_standup_env_cfg.py`, factory `make_microduck_standup_env_cfg(play=False, rough=False)`) | `episodic`, or `perpetual` with a hold time and an unwind to a safe pose |
| Switch between two commanded states | sit/stand | daemon-driven slot (not installable as a user skill) |
| Walk or move with a velocity command | velocity (`microduck_velocity_env_cfg.py`, also the shared base) | `perpetual`, walk slot |
| Short dynamic trick | roulade, kick | `episodic` |

New task: a `microduck_<name>_env_cfg.py` with a factory `make_<name>_env_cfg(play, rough)`, its own runner config and experiment name, rewards and terminations in `tasks/mdp.py`, registration in `tasks/__init__.py`. Build on the velocity base where possible.

## Section by section

| embodied.md | Task element | Notes |
|---|---|---|
| **Goal and end state** | One fixed target: joint positions and trunk height, rewarded with a Gaussian kernel plus an L1 term, active from the first step (the stand-up task does this with `pose_target_match`, `pose_l1_penalty`, `height_target_gaussian`) | Derive the targets from the body's joint ranges, not from human numbers. Observable end state → the evaluation criterion. |
| **Physical principles** | Penalties and shaping: trunk tilt, angular velocity, centre of mass over the feet, feet staying on the ground | Balance principles (base of support, low centre of mass) map to tilt and foot-contact terms. |
| **Calibration** | Domain randomization (friction, mass, servo backlash) and a curriculum (for example the depth of a stance grows with progress) | The skill says "find the value on the body"; in training the policy must work across a range, so randomize instead of fixing it. |
| **Stop signals** | Terminations and their penalties: fall (gravity direction or trunk tilt beyond a limit), joint at its limit, invalid state | The velocity base has a `fell_over` termination; the stand-up task deletes it because it starts seated, keeping only `nan_state`. A stance that starts standing should keep `fell_over`. | On the robot, its own fall and lift detection stay in charge. |
| **Safety** | Penalties on impacts (vertical acceleration, `trunk_vertical_accel_penalty`), torque and action rate; `duration_s` and an unwind time back to standing | A held pose must end in a safe pose; the robot's servos have a current limit and no thermal protection, so avoid long high-torque holds. |

## Example: horse stance (ma bu) from `martial-arts/kung-fu`

- Goal: feet wider than the hips, knees bent over the feet, trunk upright, hips lowered → target with hip_roll opened outward symmetrically, hip_pitch and knee flexed, ankle compensating so the feet stay flat, trunk height below standing height.
- Principles: centre of mass between the feet → tilt and foot-contact terms; knees over the toes → keep hip_yaw near neutral.
- Calibration: grow the stance width and depth with a curriculum; randomize friction so the feet do not slide.
- Stop signals: fall, a joint pinned at its limit, a foot losing contact.
- Safety: impact penalty when lowering; a hold of a few seconds, then unwind to standing.

The body limits the stance. In the stand-up model (`robot/microduck/robot_groundcontact.xml`, radians) hip_roll spans about ±0.38 rad (±22°), hip_yaw about −25° to +30°, hip_pitch, knee and ankle about ±90°; the stand-up config also keeps targets within 90 % of these limits. So the width comes almost only from hip_roll and stays far narrower than a human horse stance, while the depth (hip_pitch and knee) has room. Tell the user the duck's version will be a narrow, deep stance. Re-read the ranges from the model you train with: they are an example from one version of the repo.
