# From an embodied skill to tool use

A Plug-Anything embodied skill (`references/embodied.md`) describes a task as knowledge. The agent turns it into decisions about the bridge's tools; the bridge turns those into robot commands within its limits.

| Section of `embodied.md` | Becomes |
|---|---|
| Goal and end state | what "done" means in tool results (e.g. `read_depth` shows the target distance, `status` shows standing, last call was `stop`) |
| Physical principles | how the agent moves: short `move` calls, turn first then walk, slower near obstacles |
| Calibration | values found on this robot during testing (speed that stays steady, real stopping distance), written into the bridge config, never copied from the skill's examples |
| Stop signals | when the agent calls `stop` and `ask_human` (fall, lift, stale depth, person close, unexpected state) |
| Safety | limits the bridge enforces (speed, duration, minimum distance) plus rules the agent follows (no motion near edges or liquids) |

## Example: `locomotion/walk-around-obstacles`

- Before moving: `status` (standing, healthy, battery not low), `read_depth` (fresh frame).
- Walk in segments: `move` with `seconds` ≤ 2, then `read_depth`; slow down as the distance shrinks; `stop` before the calibrated stopping distance.
- Blocked: `stop`, `look` left and right, turn towards the freer side, short segment, face the target again.
- Stop signals: `fallen` or `picked_up` in `status`, depth frame older than about a second, an obstacle closer than the minimum, a person close → `stop`, then `ask_human` with the reason.
- Done: `stop` was the last motion call, `status` shows standing, depth matches the target.

Write this mapping down and show it to the user before the first run on hardware.
