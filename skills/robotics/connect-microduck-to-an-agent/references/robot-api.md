# Microduck robot API (what the bridge talks to)

From `pollen-robotics/microduck` docs (main, December 2026) and a duck-sim run. Re-check method names and fields against the version you run.

## Sockets

| Daemon | On the robot | In duck-sim | Role |
|---|---|---|---|
| `robotd` | `/run/robotd.sock` | `~/.cache/duck-sim/duck-a.sock` | motion, state, moves, modes |
| `tofd` | `/run/tofd/tof.sock` | `~/.cache/duck-sim/duck-a-tof.sock` | 8×8 depth sensor |
| `mediad` | `/run/mediad/media.sock`, HTTP `:8080/frame` | only with `DUCK_SIM_CAMERAS` | head camera |

Protocol: JSON-RPC 2.0, one JSON object per line (NDJSON), over Unix sockets.

## robotd

Notifications (no `id`, no reply, the last one wins):

```json
{"jsonrpc": "2.0", "method": "robot.move", "params": {"vx": 0.15, "vy": 0.0, "vyaw": 0.0}}
{"jsonrpc": "2.0", "method": "robot.head", "params": {"neck_pitch": 0.0, "head_pitch": 0.0, "head_yaw": 0.3, "head_roll": 0.0}}
```

`vx`, `vy` in m/s, `vyaw` in rad/s; head angles in radians.

Requests (with `id`): `robot.health` (healthy / degraded / unhealthy), `robot.subscribe` (turns the connection into a `robot.state` stream), `robot.stop`, `robot.relax`, `robot.init`, `robot.enable {"on": true}`, `robot.do` (a named move or emotion, refused from the wrong pose), `robot.autonomous {"active": false}`, `robot.policies`, `robot.mode`.

`robot.state` carries, among others: `move` (requested, applied, limited_by, source), `policy`, `safety` (`fallen`, `limp`, `picked_up`), `battery` (volts, percent), `imu`, `odom` (position, yaw).

## tofd

Send `{"jsonrpc":"2.0","id":1,"method":"tof.stream","params":{}}`; it answers `{"accepted": true, "rows": 8, "cols": 8, "hz": 15}`, then sends `tof.frame` notifications with `distance_mm` (64 values). `tof.frame` is not a method you can call.

## Facts the bridge must respect

- **Deadman:** when motion intents stop arriving for `[safety] deadman_ms` (500 ms in duck-sim's config), velocity goes to zero. Resend `robot.move` about every 50–100 ms while a move lasts; to stop, send zero velocity and stop resending.
- **Stop is not a power cut:** `robot.stop` zeroes velocity and stays standing; `robot.relax` cuts torque and the robot collapses. Use `relax` only when a human asked for it.
- **Falls and lifts:** `safety.fallen` and `safety.picked_up` in `robot.state`. The robot's own recovery depends on its configuration; never command walking until it reports standing and healthy again.
- **Battery:** the robot sits down and powers off by itself when the pack is empty; there is no automatic thermal limit, so avoid long continuous runs.
- **Autonomous mode:** turn it off (`robot.autonomous {"active": false}`) before the bridge drives; it otherwise competes for motion.
- **Bluetooth:** `duckctl call` over BLE refuses `robot.move`, `robot.head`, `robot.stop`, `robot.relax` and `robot.subscribe`. Continuous control needs the robot's own sockets: run the bridge on the robot or reach it over ssh.
