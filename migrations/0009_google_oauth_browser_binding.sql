-- Bind OAuth state to the browser that initiated the authorization request.
ALTER TABLE google_oauth_transactions ADD COLUMN browser_binding_hash TEXT NOT NULL DEFAULT '';
