-- M29 (CR-10): measured tests of skills hosted elsewhere (config/external-skills.json). Their text is never stored:
-- a run fetches it at the pinned commit and checks its digests. One row per run; the latest `done` row per
-- (version, model) is the published score. `version` is the sha256 of the pinned file list.
CREATE TABLE external_runs (
  id TEXT PRIMARY KEY,
  external_id TEXT NOT NULL,
  version TEXT NOT NULL,
  model TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed', 'deferred_cap')),
  score_with INTEGER CHECK (score_with BETWEEN 0 AND 100),
  score_without INTEGER CHECK (score_without BETWEEN 0 AND 100),
  task_count INTEGER,
  task_origin TEXT,
  skill_use REAL CHECK (skill_use IS NULL OR skill_use BETWEEN 0 AND 1),
  tokens_with INTEGER,
  tokens_without INTEGER,
  -- Tasks and assertions used, for audit; not published.
  plan TEXT NOT NULL DEFAULT '{"tasks":[]}',
  -- In our own words, never a provider body.
  reason TEXT,
  -- Whole run, a refused first provider included; counted against the monthly cap by finished_at.
  cost_usd REAL NOT NULL DEFAULT 0 CHECK (cost_usd >= 0),
  created_at TEXT NOT NULL,
  finished_at TEXT
);

CREATE INDEX external_runs_version ON external_runs (version, model);
CREATE INDEX external_runs_finished_at ON external_runs (finished_at);
