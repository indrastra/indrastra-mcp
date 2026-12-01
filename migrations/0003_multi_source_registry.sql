-- Multi-source ingestion registry and source-aware record/run tracking.
-- Preserve the current staging/production corpus and rowids so FTS5 remains aligned.
PRAGMA foreign_keys = OFF;

DROP TRIGGER IF EXISTS articles_fts_insert;
DROP TRIGGER IF EXISTS articles_fts_delete;
DROP TRIGGER IF EXISTS articles_fts_update;
DROP TABLE IF EXISTS articles_fts;
-- Drop legacy indexes before table renames so their names are available to the new tables.
DROP INDEX IF EXISTS idx_articles_publication_date;
DROP INDEX IF EXISTS idx_articles_source;
DROP INDEX IF EXISTS idx_articles_title;
DROP INDEX IF EXISTS idx_articles_source_identifier;
DROP INDEX IF EXISTS idx_harvest_runs_source_started;

CREATE TABLE sources (
  source_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('atom', 'rss', 'oai-pmh')),
  endpoint_url TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  priority INTEGER NOT NULL DEFAULT 100,
  harvest_interval_hours INTEGER NOT NULL DEFAULT 6,
  content_type TEXT NOT NULL DEFAULT 'article',
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO sources (source_id, name, source_type, endpoint_url, enabled, priority, harvest_interval_hours, content_type)
VALUES
  ('indrastra-blog', 'IndraStra Global', 'atom', 'https://www.indrastra.com/feeds/posts/default?alt=atom', 1, 10, 6, 'article'),
  ('indrastra-oai', 'IndraStra OAI-PMH', 'oai-pmh', 'https://oai.indrastra.com/', 1, 20, 6, 'article'),
  ('wiki-indrastra', 'Wiki@IndraStra', 'atom', 'https://wiki.indrastra.com/api.php?action=feedrecentchanges&days=7&feedformat=atom&hidebots=1&limit=50&urlversion=1', 0, 30, 6, 'wiki-page');

ALTER TABLE articles RENAME TO articles_legacy;
CREATE TABLE articles (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  source_id TEXT NOT NULL DEFAULT 'legacy',
  content_type TEXT NOT NULL DEFAULT 'article',
  source_identifier TEXT,
  title TEXT NOT NULL,
  author TEXT,
  publication_date TEXT,
  updated_date TEXT,
  abstract TEXT,
  content TEXT,
  url TEXT NOT NULL UNIQUE,
  categories_json TEXT NOT NULL DEFAULT '[]',
  ark_identifier TEXT,
  source_datestamp TEXT,
  last_harvested TEXT NOT NULL,
  content_hash TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO articles (
  rowid, id, source, source_id, content_type, source_identifier, title, author, publication_date,
  updated_date, abstract, content, url, categories_json, ark_identifier,
  source_datestamp, last_harvested, content_hash, created_at
)
SELECT rowid, id,
  CASE source WHEN 'atom' THEN 'atom' WHEN 'oai-pmh' THEN 'oai-pmh' ELSE source END,
  CASE source WHEN 'atom' THEN 'indrastra-blog' WHEN 'oai-pmh' THEN 'indrastra-oai' ELSE 'legacy' END,
  'article', source_identifier, title, author, publication_date, updated_date, abstract, content,
  url, categories_json, ark_identifier, source_datestamp, last_harvested, content_hash, created_at
FROM articles_legacy;

DROP TABLE articles_legacy;

CREATE INDEX IF NOT EXISTS idx_articles_publication_date ON articles(publication_date DESC);
CREATE INDEX IF NOT EXISTS idx_articles_source ON articles(source);
CREATE INDEX IF NOT EXISTS idx_articles_source_id ON articles(source_id);
CREATE INDEX IF NOT EXISTS idx_articles_title ON articles(title);
CREATE INDEX IF NOT EXISTS idx_articles_source_identifier ON articles(source, source_identifier);

ALTER TABLE harvest_runs RENAME TO harvest_runs_legacy;
CREATE TABLE harvest_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,
  source_id TEXT NOT NULL DEFAULT 'legacy',
  started_at TEXT NOT NULL,
  completed_at TEXT,
  status TEXT NOT NULL CHECK (status IN ('running', 'success', 'partial', 'failed')),
  records_seen INTEGER NOT NULL DEFAULT 0,
  records_added INTEGER NOT NULL DEFAULT 0,
  records_updated INTEGER NOT NULL DEFAULT 0,
  error_message TEXT
);
INSERT INTO harvest_runs (id, source, source_id, started_at, completed_at, status, records_seen, records_added, records_updated, error_message)
SELECT id, source, CASE source WHEN 'atom' THEN 'indrastra-blog' WHEN 'oai-pmh' THEN 'indrastra-oai' ELSE 'legacy' END,
started_at, completed_at, status, records_seen, records_added, records_updated, error_message
FROM harvest_runs_legacy;
DROP TABLE harvest_runs_legacy;
CREATE INDEX IF NOT EXISTS idx_harvest_runs_source_started ON harvest_runs(source, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_harvest_runs_source_id_started ON harvest_runs(source_id, started_at DESC);

ALTER TABLE harvest_state RENAME TO harvest_state_legacy;
CREATE TABLE harvest_state (
  source TEXT NOT NULL,
  source_id TEXT NOT NULL DEFAULT 'legacy',
  checkpoint TEXT,
  last_success_at TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (source, source_id)
);
INSERT INTO harvest_state (source, source_id, checkpoint, last_success_at, updated_at)
SELECT source, CASE source WHEN 'atom' THEN 'indrastra-blog' WHEN 'oai-pmh' THEN 'indrastra-oai' ELSE 'legacy' END,
checkpoint, last_success_at, updated_at FROM harvest_state_legacy;
DROP TABLE harvest_state_legacy;
CREATE INDEX IF NOT EXISTS idx_harvest_state_source_id ON harvest_state(source_id);

CREATE VIRTUAL TABLE articles_fts USING fts5(
  title, abstract, content, categories_json,
  content='articles', content_rowid='rowid', tokenize='unicode61'
);
CREATE TRIGGER articles_fts_insert AFTER INSERT ON articles BEGIN
  INSERT INTO articles_fts(rowid, title, abstract, content, categories_json)
  VALUES (new.rowid, new.title, new.abstract, new.content, new.categories_json);
END;
CREATE TRIGGER articles_fts_delete AFTER DELETE ON articles BEGIN
  INSERT INTO articles_fts(articles_fts, rowid, title, abstract, content, categories_json)
  VALUES ('delete', old.rowid, old.title, old.abstract, old.content, old.categories_json);
END;
CREATE TRIGGER articles_fts_update AFTER UPDATE ON articles BEGIN
  INSERT INTO articles_fts(articles_fts, rowid, title, abstract, content, categories_json)
  VALUES ('delete', old.rowid, old.title, old.abstract, old.content, old.categories_json);
  INSERT INTO articles_fts(rowid, title, abstract, content, categories_json)
  VALUES (new.rowid, new.title, new.abstract, new.content, new.categories_json);
END;
INSERT INTO articles_fts(articles_fts) VALUES ('rebuild');

PRAGMA foreign_keys = ON;
