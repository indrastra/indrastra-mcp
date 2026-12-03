-- Persist the start-of-run watermark separately from completion time.
-- The next incremental Blogger harvest must include edits made while the
-- previous harvest was reading pages; last_success_at remains the scheduler clock.
ALTER TABLE harvest_state ADD COLUMN ingestion_watermark TEXT;

UPDATE harvest_state
SET ingestion_watermark = COALESCE(
  (
    SELECT started_at
    FROM harvest_runs
    WHERE source = 'atom' AND source_id = 'indrastra-blog'
      AND status = 'success' AND completed_at IS NOT NULL
    ORDER BY id DESC
    LIMIT 1
  ),
  last_success_at
)
WHERE source = 'atom' AND source_id = 'indrastra-blog';

-- Applied before deploying the Worker version that reads this watermark.
