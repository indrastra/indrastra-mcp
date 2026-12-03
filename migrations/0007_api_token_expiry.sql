-- Add mandatory expiry to API credentials. Existing credentials receive a one-year grace period.
ALTER TABLE api_tokens ADD COLUMN expires_at TEXT NOT NULL DEFAULT '2027-12-03T00:00:00.000Z';

UPDATE api_tokens
SET expires_at = COALESCE(
  strftime('%Y-%m-%dT%H:%M:%fZ', created_at, '+365 days'),
  '2027-12-03T00:00:00.000Z'
)
WHERE expires_at = '2027-12-03T00:00:00.000Z';

CREATE INDEX IF NOT EXISTS idx_api_tokens_account_expiry
  ON api_tokens(account_id, status, expires_at);
