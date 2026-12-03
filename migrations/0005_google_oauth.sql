-- Google OpenID Connect identity mapping and short-lived OAuth transactions.
-- Additive only: existing accounts, API tokens, usage and sessions are preserved.

CREATE TABLE IF NOT EXISTS google_identities (
  google_sub TEXT PRIMARY KEY,
  account_id TEXT NOT NULL UNIQUE REFERENCES accounts(id) ON DELETE CASCADE,
  email_at_link TEXT NOT NULL COLLATE NOCASE,
  created_at TEXT NOT NULL,
  last_login_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_google_identities_account
  ON google_identities(account_id);

CREATE TABLE IF NOT EXISTS google_oauth_transactions (
  state_hash TEXT PRIMARY KEY,
  nonce TEXT NOT NULL,
  code_verifier TEXT NOT NULL,
  intent TEXT NOT NULL CHECK (intent IN ('login', 'register')),
  full_name TEXT,
  organization TEXT,
  access_purpose TEXT,
  terms_version TEXT,
  terms_accepted_at TEXT,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_google_oauth_transactions_expiry
  ON google_oauth_transactions(expires_at);
