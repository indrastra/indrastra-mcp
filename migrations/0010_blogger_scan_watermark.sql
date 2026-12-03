-- Preserve the logical start of a paginated Blogger scan until all pages complete.
-- This prevents incremental updated-min from skipping edits made while earlier pages were read.
ALTER TABLE harvest_state ADD COLUMN ingestion_scan_started_at TEXT;
