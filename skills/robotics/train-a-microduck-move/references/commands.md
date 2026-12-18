# Commands

From `microduck_rl` (`AGENTS.md`, `README.md`, `scripts/hf/README.md`, `pyproject.toml`) and Microduck's `docs/policy-manifest.md` and `docs/robot/cheatsheet.md`, as written at the time of this skill. Run each script's `--help` to confirm flags before use.

## Develop and train

```bash
uv run list-envs                                         # registered tasks, if your mjlab version provides it; otherwise read tasks/__init__.py
uv run train <TASK_ID> --env.scene.num-envs 64 --agent.max_iterations 5     # smoke test, always first
uv run train <TASK_ID> --env.scene.num-envs 4096         # local, CUDA GPU
uv run train <TASK_ID> --env.scene.num-envs 4096 --agent.max_iterations 1000 --hf-jobs   # Hugging Face Jobs (paid; needs HF and wandb logins)
```

Budgets given by the repo: simple episodic tricks about 1000 iterations at 4096 environments; gaits and recovery 4000 to 6000. Ask the user before a paid run.

## Export and publish

```bash
uv run scripts/export.py <TASK_ID> --wandb-run-path <entity/project/run>
uv run publish --task <TASK_ID> --wandb-run-path <entity/project/run> --checkpoint <N> \
  --repo <user>/microduck-<name> --kind episodic --duration-s <seconds> --dry-run
```

Drop `--dry-run` only after the user approves the upload. The manifest declares `kind` (`episodic` ends by itself and returns to a safe pose, `perpetual` runs until told), `duration_s`, `unwind_s` and the entry pose.

## Install on the robot (owner runs these)

```bash
robotctl policy add <name> <user>/microduck-<name>       # constant-command episodic policy → a named skill
robotctl policy add <name> <user>/microduck-<name> --hold <seconds>   # held pose (perpetual with unwind_s)
robotctl robot do <name>                                 # run it; the robot must be driving and in the entry pose
```

The policy install commands need `sudo` on the robot. From a laptop over Bluetooth, `duckctl policy skill <name> --path <dir> --duration <s>` and `duckctl do <name>` do the same.

Before the first run on hardware: test in the simulator, soft floor, free space, someone ready to lift the robot, battery charged. Cutting motor power (`robotctl robot relax --yes`) makes the robot collapse.
