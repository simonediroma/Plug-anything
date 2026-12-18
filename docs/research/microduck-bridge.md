# Microduck — API notes for an MCP bridge

Research note (2026-12-18), not a spec. Read from `pollen-robotics/microduck` `main`: README, `docs/design/architecture.md`, `docs/design/robotd-design.md`, `docs/design/autonomous.md`, `docs/robot/{cheatsheet,duckctl,simulation,nfc-tags}.md`. Parts of `cheatsheet.md` and `robotd-design.md` were only summarised: verify before building.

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
- **tofd** `/run/tofd/tof.sock`: `tof.stream` / `tof.frame`, 8×8 depth at 15 Hz.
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
