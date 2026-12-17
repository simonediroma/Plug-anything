-- M8: contributor API keys (BYOK), AES-GCM encrypted with KEY_ENCRYPTION_KEY; one key per provider per GitHub login.
CREATE TABLE contributor_keys (
  -- GitHub logins are case-insensitive: skills.on_behalf_of may differ in case from the OAuth login.
  github_login TEXT NOT NULL COLLATE NOCASE,
  provider TEXT NOT NULL CHECK (provider IN ('openai', 'anthropic', 'openrouter')),
  ciphertext BLOB NOT NULL,
  iv BLOB NOT NULL,
  -- Model for BYOK runs; NULL = TEST_MODEL on this provider.
  model TEXT,
  last4 TEXT NOT NULL CHECK (length(last4) <= 4),
  created_at TEXT NOT NULL,
  PRIMARY KEY (github_login, provider)
);
