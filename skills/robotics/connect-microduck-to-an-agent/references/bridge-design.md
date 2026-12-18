# Bridge design

A small MCP server over stdio, started by the user on the robot or on a laptop that reaches the robot's sockets. Any MCP server library works; keep it to one process and a few hundred lines.

## Tools (keep the set small)

| Tool | Does | Limits enforced inside the bridge |
|---|---|---|
| `status` | `robot.health` + latest `robot.state` (fallen, picked_up, battery, policy, odom) | — |
| `move` (`vx`, `vyaw`, `seconds`) | resends `robot.move` every 50–100 ms for `seconds`, then sends zero velocity | clamp `vx`, `vyaw` to the agreed limits; cap `seconds` (e.g. 5); refuse while fallen, lifted or unhealthy; abort early on fall, lift or obstacle closer than the agreed minimum |
| `stop` | zero velocity now, cancels any running `move` | always allowed |
| `look` (`yaw`, `pitch`) | `robot.head` | clamp to the head's range |
| `read_depth` | latest `tof.frame`: closest distance in the central columns + age of the frame | report the age; never return an old frame as fresh |
| `ask_human` (`reason`) | stops motion and surfaces the reason to the user | always allowed |

Optional later: `do` (`name`) for trained moves, limited to a list the user approved.

## Rules

- **Limits live in the bridge.** The agent's instructions repeat them, but the bridge enforces them; a request beyond a limit is clamped or refused with a clear error.
- **Fail safe.** On any error, timeout, lost socket or exception during a move: send zero velocity and stop resending. If the agent stops calling, the robot's deadman stops it too.
- **One mover.** Only the bridge sends motion: turn off autonomous mode at start, and refuse to start if the gamepad or another client is driving (`move.source` in `robot.state`).
- **Read state continuously.** Keep one `robot.subscribe` and one `tof.stream` connection open and use their latest values; reconnect on loss and report staleness.
- **Log every command** with time, inputs, clamped values and outcome, so a test run can be checked afterwards.
- **No network exposure.** stdio only; never open a port for the bridge.

## Configuration

Socket paths and limits come from a config file or environment variables, so the same bridge runs against duck-sim (`~/.cache/duck-sim/duck-a.sock`) and the robot (`/run/robotd.sock`). Start with conservative limits, for example the robot's own gamepad speed or lower, and raise them only after the real-robot checks.
