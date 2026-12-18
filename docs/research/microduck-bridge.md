# Microduck — API notes for an MCP bridge

Research note (2026-12-18), not a spec. **Owner decision (2026-12-18): we do not build the bridge; Plug-Anything stays knowledge only.** The bridge sections below describe what a third party (or Pollen) would need, for reference. Read from `pollen-robotics/microduck` `main`: README, `docs/design/architecture.md`, `docs/design/robotd-design.md`, `docs/design/autonomous.md`, `docs/robot/{cheatsheet,duckctl,simulation,nfc-tags}.md`. Parts of `cheatsheet.md` and `robotd-design.md` were only summarised: verify before building.

## Why a bridge

Plug-Anything skills are knowledge, never robot control (architectural constraint). To let an agent act on a Microduck, a **separate** MCP server (own repo, not this Worker) exposes the robot's primitives as tools; the agent loads skills like `locomotion/walk-around-obstacles` from the hub and acts through the bridge.

```
agent ─┬─ hub /mcp  → search → skill://locomotion/walk-around-obstacles/...
       └─ microduck-bridge (MCP, stdio, on laptop or robot) → JSON-RPC → robotd
```

## Robot interface

- **robotd** `/run/robotd.sock`, JSON-RPC 2.0, NDJSON (one object per line).
  - Notifications (no reply, last writer wins): `robot.move {vx, vy, vyaw}` (m/s, rad/s), `robot.head {neck_pitch, head_pitch, head_yaw, head_roll}` (rad).
  - Requests: `robot.init`, `robot.enable {on}`, `robot.stop` (zero velocity, still standing), `robot.relax` (torque off, collapses), `robot.health` (healthy/degraded/unhealthy), `robot.subscribe` (→ `robot.state` stream), `robot.do <name>` (skills/emotions, refused from wrong pose), `robot.policies`, `robot.mode`, `robot.autonomous {active}`, `robot.soccer`, `robot.laserTrack`, `robot.sound`, `robot.mouth`.
  - `robot.state` fields: `move` (requested/applied/limited_by/source), `safety` (fallen, limp, picked_up), `battery` (volts, percent), `imu` (gyro, quat), `odom` (position, yaw), `frames`, `autonomous`.
- **tofd** `/run/tofd/tof.sock`: request `tof.stream` (answers `{accepted, rows: 8, cols: 8, hz: 15}`), then `tof.frame` notifications with `distance_mm[64]`; `tofd` serves only `tof.stream` and `head_imu.stream`.
- **mediad** `/run/mediad/media.sock`: `media.frame`; HTTP `GET :8080/frame` (PNG).
- **Remote:** `duckctl call <method> '<json>'` over Bluetooth — but BLE refuses `robot.move`, `robot.head`, `robot.stop`, `robot.relax`, `robot.subscribe` (error 14). Continuous control needs Wi‑Fi/ssh or running on the robot.
- **Trained moves:** walk (velocity), stand, sit/stand toggle, `kick_left`/`kick_right`, `ground_pick`, `roulade`, self get-up after a fall; modes walk/roller/laser/soccer/autonomous.

## Safety facts the bridge must respect

- Deadman: velocity → 0 when intents stop arriving (`[safety] deadman_ms`): the bridge must resend `robot.move` periodically while walking, and stop sending on any error.
- `robot.stop` is not an emergency power cut; `robot.relax` cuts torque (robot collapses).
- Fall: detected from gravity (debounced 0.2 s); recovery behaviour depends on config (docs conflict). Lift (`picked_up`) pauses the policy.
- Battery: auto sit-down and power-off at 6.6 V (full 8.2 V). No automatic thermal limit.
- `autod` (onboard brain) yields to the pad; a bridge should turn autonomous off before driving.

## Simulation

`scripts/duck-sim` runs the real `robotd --sim` against a MuJoCo body (from `microduck_rl`), same JSON-RPC surface; sockets `~/.cache/duck-sim/duck-a.sock`, `duck-a-tof.sock`. A bridge can be developed and a skill exercised without hardware — the basis for a future CR on measured embodied tests.

## Proposed bridge tools (minimal)

`status` (health + state snapshot), `walk {vx, vyaw, seconds}` (bounded, resends intents, stops on fall/lift/obstacle), `stop`, `look {yaw, pitch}`, `depth` (latest 8×8 frame + age), `do {name}`, `snapshot` (camera PNG). Hard caps in the bridge, not in the skill.

## Tried in duck-sim (2026-12-18)

Ran `scripts/duck-sim` headless (`DUCK_SIM_VIEWER=0`) in a Linux cloud container: 4 CPUs, no GPU. Inputs: `microduck@main`, `microduck_rl@develop` after `uv sync`, and the official policy set from `scripts/seed-policies.sh`. Startup takes a few minutes for the first `cargo build`.

What works, so a bridge can be built and tested without hardware:
- `robotd` came up healthy at 50.0 Hz with 0 missed ticks. It rose from `SIT` to standing (trunk 0.115 m), and the world ran at 1.00× real time.
- **JSON-RPC from Python** on `~/.cache/duck-sim/duck-a.sock`:
  - `robot.subscribe` streams `robot.state`;
  - `robot.move {vx: 0.15}` sent every 50 ms showed up as `move.applied = [0.15, 0, 0]` with `policy: "walk"`;
  - `safety` and `odom` were read back.
- **Deadman:** `deadman_ms = 500`. When intents stop, robotd logs "intents went stale — the velocity command is zeroed".
- **Depth:** `tof.stream` on `duck-a-tof.sock` gives 8×8 frames at 15 Hz (`sensor: "sim"`).

What does not work yet:
- **Locomotion is weak in sim.** `duck-sim drive` at 0.15 m/s moved 1 cm in 8 s, and 0.8 rad/s turned 8° in 8 s. Driving over JSON-RPC moved about 5 cm in 6 s. Upstream documents a forward shortfall that is "still open": they measure 0.06 of 0.15 m/s. Our run was worse, cause not found. So the sim validates the interface and the safety logic, not walking performance.
- Not started: camera (`mediad`, needs gstreamer), the `boot` container form, and pickup detection (model missing off-robot).

Run it again:

```sh
cd microduck_rl && uv sync
cd ../microduck && sh scripts/seed-policies.sh ~/.cache/duck-sim/policies
DUCK_SIM_VIEWER=0 DUCK_SIM_RL=../microduck_rl sh scripts/duck-sim
sh scripts/duck-sim status; sh scripts/duck-sim down
```

