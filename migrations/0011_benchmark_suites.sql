-- M17 (CR-6): benchmark suites. Suite items are bundled with the Worker (benchmarks/<name>/<version>/suite.json); D1
-- keeps only what a run needs to stay comparable and auditable.

-- The digest (sha256 of the suite file in JCS) of each suite version, pinned when it first runs: a bundled file that no
-- longer matches its pinned digest is never run under that version (a change must be a new version).
CREATE TABLE benchmark_suites (
  name TEXT NOT NULL,
  version TEXT NOT NULL,
  digest TEXT NOT NULL,
  pinned_at TEXT NOT NULL,
  PRIMARY KEY (name, version)
);

-- One row per (suite run, item, run index): the item run with the skill and, unless the baseline is reused, without it.
-- A suite run is a test_runs row (task_origin suite:<name>@<version>) whose LLM spend lives here, by finished_at, in the
-- monthly cap (tests/budget.ts). status 'retrying' = an attempt failed and the queue retries it (its spend is kept).
CREATE TABLE suite_units (
  run_id TEXT NOT NULL REFERENCES test_runs (id),
  item INTEGER NOT NULL CHECK (item >= 0),
  run INTEGER NOT NULL CHECK (run >= 0),
  status TEXT NOT NULL CHECK (status IN ('retrying', 'done', 'failed')),
  key_mode TEXT NOT NULL CHECK (key_mode IN ('project', 'byok')),
  -- Assertions (text) or checks (behaviour) passed out of total, per side; without_* NULL when the baseline is reused.
  with_passed INTEGER,
  with_total INTEGER,
  without_passed INTEGER,
  without_total INTEGER,
  skill_use REAL CHECK (skill_use IS NULL OR skill_use BETWEEN 0 AND 1),
  tokens_with INTEGER NOT NULL DEFAULT 0,
  tokens_without INTEGER NOT NULL DEFAULT 0,
  tokens_in INTEGER NOT NULL DEFAULT 0,
  tokens_out INTEGER NOT NULL DEFAULT 0,
  cost_usd REAL NOT NULL DEFAULT 0 CHECK (cost_usd >= 0),
  -- The share of cost_usd spent on the side without the skill (agent and judge calls): the baseline's own cost.
  cost_without REAL NOT NULL DEFAULT 0 CHECK (cost_without >= 0),
  reason TEXT,
  finished_at TEXT NOT NULL,
  PRIMARY KEY (run_id, item, run)
);

CREATE INDEX suite_units_finished_at ON suite_units (finished_at);

-- The "without" side depends only on the suite version and the model: measured once, reused by every later skill on
-- that suite and model with the same runs and items. run_id = the suite run whose units hold the without results.
CREATE TABLE suite_baselines (
  suite TEXT NOT NULL,
  version TEXT NOT NULL,
  model TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('text', 'behaviour')),
  runs INTEGER NOT NULL CHECK (runs > 0),
  items INTEGER NOT NULL CHECK (items > 0),
  run_id TEXT NOT NULL REFERENCES test_runs (id),
  cost_usd REAL NOT NULL CHECK (cost_usd >= 0),
  measured_at TEXT NOT NULL,
  PRIMARY KEY (suite, version, model, kind)
);

-- Suite scores: runs per item, the 95 % interval over items of each side (percent), and pass^k for behaviour (share of
-- items passed in every run, 0..1). NULL on scores that are not from a suite.
ALTER TABLE skill_scores ADD COLUMN runs INTEGER CHECK (runs IS NULL OR runs > 0);
ALTER TABLE skill_scores ADD COLUMN with_low REAL CHECK (with_low IS NULL OR with_low BETWEEN 0 AND 100);
ALTER TABLE skill_scores ADD COLUMN with_high REAL CHECK (with_high IS NULL OR with_high BETWEEN 0 AND 100);
ALTER TABLE skill_scores ADD COLUMN without_low REAL CHECK (without_low IS NULL OR without_low BETWEEN 0 AND 100);
ALTER TABLE skill_scores ADD COLUMN without_high REAL CHECK (without_high IS NULL OR without_high BETWEEN 0 AND 100);
ALTER TABLE skill_scores ADD COLUMN pass_all_with REAL CHECK (pass_all_with IS NULL OR pass_all_with BETWEEN 0 AND 1);
ALTER TABLE skill_scores ADD COLUMN pass_all_without REAL CHECK (pass_all_without IS NULL OR pass_all_without BETWEEN 0 AND 1);
