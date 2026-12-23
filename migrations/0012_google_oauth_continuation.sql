-- Preserve an MCP OAuth authorization request through Google sign-in.
ALTER TABLE google_oauth_transactions ADD COLUMN continuation_url TEXT;
