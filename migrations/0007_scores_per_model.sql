-- M16 (CR-7 Part C): scores per model of the reference set, task origin, skill use and token cost.

-- One row per (version, model, kind). `model` is the `provider:model` ref the run used (a reference-set entry, or the
-- contributor's model for a BYOK run). Rows are written only while their version is current and kept per version:
-- every reader joins on skills.current_version, so a new current version shows none of its predecessor's scores, and
-- a version that becomes current again (A -> B -> A, same bytes) shows its own scores again (catalog/store.ts).
CREATE TABLE skill_scores (
  skill_id TEXT NOT NULL REFERENCES skills (id) ON DELETE RESTRICT,
  version_digest TEXT NOT NULL REFERENCES skill_versions (digest),
  model TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('text', 'behaviour')),
  score_with INTEGER NOT NULL CHECK (score_with BETWEEN 0 AND 100),
  score_without INTEGER NOT NULL CHECK (score_without BETWEEN 0 AND 100),
  task_count INTEGER NOT NULL CHECK (task_count > 0),
  -- author | generated-from-skill | generated-independent | suite:<name>@<version> (M17).
  task_origin TEXT NOT NULL,
  -- Share of the skill's steps the run with the skill followed, 0..1; evidence only, never part of the score. NULL = not measured.
  skill_use REAL CHECK (skill_use IS NULL OR skill_use BETWEEN 0 AND 1),
  -- Tokens (input + output) of the agent calls with and without the skill; judge calls excluded. NULL = not measured.
  tokens_with INTEGER CHECK (tokens_with IS NULL OR tokens_with >= 0),
  tokens_without INTEGER CHECK (tokens_without IS NULL OR tokens_without >= 0),
  run_id TEXT NOT NULL REFERENCES test_runs (id),
  measured_at TEXT NOT NULL,
  PRIMARY KEY (version_digest, model, kind)
);

CREATE INDEX skill_scores_skill ON skill_scores (skill_id);

ALTER TABLE test_runs ADD COLUMN task_origin TEXT;
ALTER TABLE test_runs ADD COLUMN skill_use REAL CHECK (skill_use IS NULL OR skill_use BETWEEN 0 AND 1);
-- All tokens of the run (agent and judge calls), next to cost_usd.
ALTER TABLE test_runs ADD COLUMN tokens_in INTEGER NOT NULL DEFAULT 0;
ALTER TABLE test_runs ADD COLUMN tokens_out INTEGER NOT NULL DEFAULT 0;
-- Why a run did not run (e.g. no project key for its provider), in our own words; never a provider body.
ALTER TABLE test_runs ADD COLUMN reason TEXT;

-- Legacy skills.score_* and skills.behaviour_* columns are RETIRED: no code writes or reads them after M16, every
-- surface reads skill_scores (catalog/scores.ts). Kept only because dropping columns with CHECK constraints needs a
-- table rebuild. A mirror of one model's score could be read as "the" score, which the no-average rule forbids.
-- Backfill: current-version scores measured before M16 (project key, plan source in test_runs.plan) move here.
INSERT INTO skill_scores (skill_id, version_digest, model, kind, score_with, score_without, task_count, task_origin, run_id, measured_at)
SELECT s.id, s.current_version,
       CASE WHEN s.score_model LIKE '%/%' THEN 'openrouter:' WHEN s.score_model LIKE 'gpt-%' THEN 'openai:' ELSE 'anthropic:' END || s.score_model,
       'text', s.score_with, s.score_without, s.score_tasks,
       CASE json_extract(r.plan, '$.source') WHEN 'evals' THEN 'author' ELSE 'generated-from-skill' END,
       r.id, COALESCE(r.finished_at, s.updated_at)
FROM skills s
JOIN test_runs r ON r.id = (
  SELECT id FROM test_runs t WHERE t.version_digest = s.current_version AND t.kind = 'text' AND t.status = 'done'
  ORDER BY t.finished_at DESC LIMIT 1)
WHERE s.score_with IS NOT NULL AND s.score_without IS NOT NULL AND s.score_model IS NOT NULL AND s.score_tasks > 0;

INSERT INTO skill_scores (skill_id, version_digest, model, kind, score_with, score_without, task_count, task_origin, run_id, measured_at)
SELECT s.id, s.current_version,
       CASE WHEN s.behaviour_model LIKE '%/%' THEN 'openrouter:' WHEN s.behaviour_model LIKE 'gpt-%' THEN 'openai:' ELSE 'anthropic:' END || s.behaviour_model,
       'behaviour', s.behaviour_with, s.behaviour_without, s.behaviour_scenarios,
       CASE s.behaviour_source WHEN 'evals' THEN 'author' ELSE 'generated-from-skill' END,
       r.id, COALESCE(r.finished_at, s.updated_at)
FROM skills s
JOIN test_runs r ON r.id = (
  SELECT id FROM test_runs t WHERE t.version_digest = s.current_version AND t.kind = 'behaviour' AND t.status = 'done'
  ORDER BY t.finished_at DESC LIMIT 1)
WHERE s.behaviour_with IS NOT NULL AND s.behaviour_without IS NOT NULL AND s.behaviour_model IS NOT NULL AND s.behaviour_scenarios > 0;

-- test_runs.model holds the `provider:model` ref from M16 on; earlier rows named the model only.
UPDATE test_runs
SET model = CASE WHEN model LIKE '%/%' THEN 'openrouter:' WHEN model LIKE 'gpt-%' THEN 'openai:' ELSE 'anthropic:' END || model
WHERE model NOT LIKE '%:%';
