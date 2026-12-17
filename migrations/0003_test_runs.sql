-- M7: measured tests, one row per (skill version, test job).
CREATE TABLE test_runs (
  id TEXT PRIMARY KEY,
  skill_id TEXT NOT NULL REFERENCES skills (id) ON DELETE RESTRICT,
  version_digest TEXT NOT NULL REFERENCES skill_versions (digest),
  model TEXT NOT NULL,
  key_mode TEXT NOT NULL CHECK (key_mode IN ('project', 'byok')),
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed', 'deferred_cap')),
  score_with INTEGER CHECK (score_with BETWEEN 0 AND 100),
  score_without INTEGER CHECK (score_without BETWEEN 0 AND 100),
  -- Actual spend from provider usage; counted against the monthly cap by finished_at.
  cost_usd REAL NOT NULL DEFAULT 0 CHECK (cost_usd >= 0),
  -- Tasks + assertions used ({"source", "tasks": [{prompt, assertions}]}); empty until planned.
  plan TEXT NOT NULL DEFAULT '{"tasks":[]}',
  created_at TEXT NOT NULL,
  finished_at TEXT
);

CREATE INDEX test_runs_version ON test_runs (version_digest);
CREATE INDEX test_runs_finished_at ON test_runs (finished_at);
