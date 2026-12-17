-- M1: catalog of skills, content-addressed versions and their files.
CREATE TABLE skills (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  license TEXT,
  status TEXT NOT NULL DEFAULT 'unverified' CHECK (status IN ('unverified', 'verified')),
  has_embodied INTEGER NOT NULL DEFAULT 0 CHECK (has_embodied IN (0, 1)),
  -- Deferred: a skill and its first version are inserted in the same transaction.
  current_version TEXT NOT NULL REFERENCES skill_versions (digest) DEFERRABLE INITIALLY DEFERRED,
  score_with INTEGER CHECK (score_with BETWEEN 0 AND 100),
  score_without INTEGER CHECK (score_without BETWEEN 0 AND 100),
  score_model TEXT,
  score_tasks INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE skill_versions (
  digest TEXT PRIMARY KEY,
  skill_id TEXT NOT NULL REFERENCES skills (id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
  manifest TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX skill_versions_skill_id ON skill_versions (skill_id);

CREATE TABLE skill_files (
  version_digest TEXT NOT NULL REFERENCES skill_versions (digest) ON DELETE RESTRICT,
  path TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  size INTEGER NOT NULL,
  PRIMARY KEY (version_digest, path)
);
