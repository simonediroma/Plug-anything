-- M23 (CR-9): per-agent tokens for company instances. Only the SHA-256 hash of a token is stored.
-- No delete: a revoked row stays for audit; revoked_at is set once and never cleared.
CREATE TABLE agent_tokens (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  token_hash TEXT NOT NULL UNIQUE,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT
);
