-- M20 (CR-8): contributors can save Google (Gemini) and NVIDIA keys. SQLite cannot alter a CHECK, so the table is
-- rebuilt. Every row is copied unchanged (ciphertext, iv, github_id, model): the AES-GCM AAD is `github_id:provider`,
-- and neither changes, so every stored key still decrypts. wrangler applies a migration file in one transaction.
CREATE TABLE contributor_keys_new (
  github_id INTEGER NOT NULL CHECK (github_id > 0),
  -- Display only, refreshed at each sign-in; never used for lookups.
  github_login TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('openai', 'anthropic', 'openrouter', 'google', 'nvidia')),
  ciphertext BLOB NOT NULL,
  iv BLOB NOT NULL,
  -- Model for BYOK runs; NULL = TEST_MODEL on this provider.
  model TEXT,
  last4 TEXT NOT NULL CHECK (length(last4) <= 4),
  created_at TEXT NOT NULL,
  PRIMARY KEY (github_id, provider)
);
INSERT INTO contributor_keys_new (github_id, github_login, provider, ciphertext, iv, model, last4, created_at)
  SELECT github_id, github_login, provider, ciphertext, iv, model, last4, created_at FROM contributor_keys;
DROP TABLE contributor_keys;
ALTER TABLE contributor_keys_new RENAME TO contributor_keys;
