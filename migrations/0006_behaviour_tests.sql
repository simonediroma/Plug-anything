-- CR-5 (M14). Level 1: which skill files were in the test context. Level 2: behaviour runs for embodied skills,
-- stored as their own test_runs rows (their spend counts against the monthly cap like any run).
ALTER TABLE test_runs ADD COLUMN kind TEXT NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'behaviour'));
-- JSON {"included": [paths], "omitted": [{"path", "reason"}]}; NULL for runs before CR-5.
ALTER TABLE test_runs ADD COLUMN context_files TEXT;

-- Behaviour score: shown separately from the text score, never changes skills.status (CR-5).
ALTER TABLE skills ADD COLUMN behaviour_with INTEGER CHECK (behaviour_with BETWEEN 0 AND 100);
ALTER TABLE skills ADD COLUMN behaviour_without INTEGER CHECK (behaviour_without BETWEEN 0 AND 100);
ALTER TABLE skills ADD COLUMN behaviour_model TEXT;
ALTER TABLE skills ADD COLUMN behaviour_scenarios INTEGER CHECK (behaviour_scenarios IS NULL OR behaviour_scenarios > 0);
ALTER TABLE skills ADD COLUMN behaviour_source TEXT CHECK (behaviour_source IS NULL OR behaviour_source IN ('evals', 'generated'));
