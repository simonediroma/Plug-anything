# Fry an egg — embodied layer

> **Disclaimer: this file is knowledge, not robot control.** It describes goals, physics and checks for a body to translate into its own primitives. It sends no commands and guarantees nothing about any device; it has not been tested on a robot or in a simulator. Every number below is an example measured under stated conditions, never a setting to copy.

Body classes it was written for: a manipulator (arm with gripper) that can hold a spatula, with a camera over the pan and a way to read the pan or fat temperature.

## Goal and end state

- **Goal:** one egg, out of its shell, cooked in a pan and moved to a plate.
- **Observable end state:** the plate holds one egg; the white is opaque across its whole area (no translucent region next to the yolk); no shell fragments are visible; the heat source is off; nothing is burning.
- **Intermediate states to verify:** fat spread over the pan bottom → egg contents in the pan, shell outside it → white opaque → egg on the plate.

## Physical principles

- **Fragility.** An eggshell resists slow, even pressure on its curved surface far better than a point load or an impact. Grip with a wide, distributed contact; crack with a short impact on a flat or rounded surface, not by squeezing.
- **Variability.** Shell strength changes from egg to egg (size, age, the hen), so the grip must come from feedback on the egg in hand, not from a stored force.
- **Heat transfer.** Fat carries heat from the pan to the egg and keeps it from sticking. The white sets as its proteins coagulate; the side touching the pan sets first, the top last. Too much heat sets the bottom before the top and then burns it.
- **Smoke.** Every fat has a point where it starts to smoke and break down; smoke means too hot, regardless of the reading of any thermometer.
- **Slippery, deformable load.** A cooked egg on a spatula slides and folds. Keep the spatula flat and the motion slow; tilt only to slide it off over the plate.

## Calibration

Calibrate on the actual egg, pan and stove, each time:

1. **Grip:** close on the egg until it stops slipping when lifted a little, then stop increasing force. If the camera or a force signal shows the shell deforming or cracking in the hand, open and treat the egg as cracked.
2. **Crack:** start with a gentle tap on the pan rim or a flat surface; check for a visible crack line; repeat with slightly more speed only if there is none. The right tap is the weakest one that cracks the shell.
3. **Heat:** raise the heat in steps and watch the fat: it should flow freely and shimmer. A drop of egg white placed in the fat should start to turn opaque at its edge within a few seconds. Back off at the first sign of smoke.
4. **Doneness:** compare the white near the yolk with the edges; continue until both are opaque. If the edges brown fast while the center is clear, lower the heat or cover the pan.

## Stop signals

Stop the task, turn off the heat if possible, and ask a human when:

- smoke, flames or a burning smell appear;
- the egg, the fat or the pan leaves the expected area (spill, pan slides);
- the shell breaks in the gripper or shell fragments fall into the pan and cannot be removed;
- a person, animal or object enters the workspace near the heat;
- any sensor the plan depends on (camera, temperature) stops giving readings;
- the observable state does not match the expected step after a reasonable time.

## Safety constraints

- Never touch the pan, the heat source or the hot fat with parts not made for heat; hold the spatula, not the pan, unless the handle is designed for it.
- Move slowly near hot fat: fast motions splash it.
- Do not leave the heat on unattended; the last step turns it off.
- With people nearby, reduce speed and keep the arm away from them; stop if someone reaches into the workspace.
- Water on hot fat spatters: keep wet objects away from the pan; never put out a fat fire with water.
- Food safety: for vulnerable eaters, cook until both white and yolk are firm.

## Examples with real values

Starting points only, each valid only under its conditions:

| Quantity | Example value | Conditions | Source |
|---|---|---|---|
| Force that breaks an eggshell | about 35 N on average, from about 10 N to about 59 N | Hen eggs, slow compression between flat plates in a laboratory; varies with egg weight and loading axis | [PMC6003389](https://pmc.ncbi.nlm.nih.gov/articles/PMC6003389/) |
| Temperature at which egg white forms a soft gel | around 65 °C | Egg white heated in a laboratory study of its proteins; the white looks set above this | [Yamashita et al. 1998](https://www.jstage.jst.go.jp/article/bbb/62/3/62_3_593/_article/-char/en) |
| Safe internal temperature for egg dishes | 160 °F (71 °C) | US food safety guidance for dishes containing eggs | [USDA FSIS](https://www.fsis.usda.gov/food-safety/safe-food-handling-and-preparation/eggs/shell-eggs-farm-table) |

The lowest shell-breaking force in the range matters more than the average: the calibration above (stop increasing grip once the egg no longer slips) keeps the force far below it.
