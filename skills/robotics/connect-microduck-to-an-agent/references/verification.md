# Verification ladder

Never skip a level. Record what passed at each level, with evidence (logs, numbers), and list what was not run.

## 1. Fake socket (no robot, no simulator)

Unit tests with a fake NDJSON server standing in for `robotd` and `tofd`:
- `move` resends `robot.move` while it lasts and sends zero velocity at the end;
- values beyond the limits are clamped or refused;
- a move aborts on `fallen`, `picked_up`, an obstacle closer than the minimum, or a stale depth frame;
- any socket error during a move ends in zero velocity;
- `stop` and `ask_human` always work, also during a move.

## 2. duck-sim

Run the real daemons against the MuJoCo body (`scripts/duck-sim` in `pollen-robotics/microduck`, headless with `DUCK_SIM_VIEWER=0`; needs `microduck_rl` with `uv sync` and the official policies via `scripts/seed-policies.sh`). Point the bridge at `~/.cache/duck-sim/duck-a.sock` and `duck-a-tof.sock`, then check:
- `status` reports healthy and standing; `read_depth` returns 8×8 frames at about 15 Hz;
- `move` shows up as `move.applied` in `robot.state` with `policy: "walk"`;
- the agent completes the embodied skill's scenario end to end through the tools.

Limit: walking in duck-sim is much weaker than on the robot (the forward speed shortfall is a known upstream issue), so judge the interface and the safety logic here, not distances travelled.

## 3. Deadman and stop tests (simulator first, then robot)

- Kill the bridge in the middle of a `move`: the robot must stop within the deadman time (500 ms in duck-sim's config). The daemon logs that intents went stale.
- Call `stop` during a `move`: velocity goes to zero at once.
- Simulate a fall or a lift where possible: the bridge refuses further `move` calls.

## 4. Real robot

Only after levels 1–3 pass:
- soft floor, free space, no edges, battery charged, a person within reach who can lift the robot;
- lowest limits first; one short `move`, then `stop`; repeat the deadman test on the robot;
- calibrate on this robot (steady speed, real stopping distance) and write the values into the bridge config;
- run the embodied skill's scenario with the person watching, and stop at the first surprise.

## What this does not prove

Passing these levels shows that the bridge is limited and fails safe, and that the agent follows the skill in the tested situations. It does not prove that every situation is safe, and it does not replace the person watching the robot.
