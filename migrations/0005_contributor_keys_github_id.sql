-- CR-3: contributor keys belong to the immutable GitHub numeric id; a login can be renamed and re-registered.
-- Production had 0 rows in contributor_keys (checked 2026-12-18), so the table is rebuilt with no re-encryption
-- (the AES-GCM AAD changes from login:provider to id:provider anyway).
DROP TABLE contributor_keys;
CREATE TABLE contributor_keys (
  github_id INTEGER NOT NULL CHECK (github_id > 0),
  -- Display only, refreshed at each sign-in; never used for lookups.
  github_login TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('openai', 'anthropic', 'openrouter')),
  ciphertext BLOB NOT NULL,
  iv BLOB NOT NULL,
  -- Model for BYOK runs; NULL = TEST_MODEL on this provider.
  model TEXT,
  last4 TEXT NOT NULL CHECK (length(last4) <= 4),
  created_at TEXT NOT NULL,
  PRIMARY KEY (github_id, provider)
);

-- GitHub id of the merged PR's author, sent by CI at ingest (never from PROVENANCE.json). NULL = no BYOK key lookup.
ALTER TABLE skills ADD COLUMN on_behalf_of_id INTEGER CHECK (on_behalf_of_id IS NULL OR on_behalf_of_id > 0);
-- The skills ingested before CR-3 are all the owner's (GitHub id 1937788).
UPDATE skills SET on_behalf_of_id = 1937788 WHERE on_behalf_of = 'simonediroma' COLLATE NOCASE;
