-- Aggregate daily request quotas at the account level so creating multiple API tokens
-- cannot multiply the account's daily allowance.

CREATE TABLE IF NOT EXISTS account_daily_usage (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  usage_date TEXT NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  last_request_at TEXT NOT NULL,
  PRIMARY KEY (account_id, usage_date)
);

CREATE INDEX IF NOT EXISTS idx_account_daily_usage_date
  ON account_daily_usage(usage_date);
