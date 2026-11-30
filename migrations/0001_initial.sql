PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS articles (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL CHECK (source IN ('atom', 'oai-pmh')),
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

CREATE INDEX IF NOT EXISTS idx_articles_publication_date
  ON articles(publication_date DESC);

CREATE INDEX IF NOT EXISTS idx_articles_source
  ON articles(source);

CREATE INDEX IF NOT EXISTS idx_articles_title
  ON articles(title);

CREATE INDEX IF NOT EXISTS idx_articles_source_identifier
  ON articles(source, source_identifier);

CREATE TABLE IF NOT EXISTS harvest_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL CHECK (source IN ('atom', 'oai-pmh')),
  started_at TEXT NOT NULL,
  completed_at TEXT,
  status TEXT NOT NULL CHECK (status IN ('running', 'success', 'partial', 'failed')),
  records_seen INTEGER NOT NULL DEFAULT 0,
  records_added INTEGER NOT NULL DEFAULT 0,
  records_updated INTEGER NOT NULL DEFAULT 0,
  error_message TEXT
);

CREATE INDEX IF NOT EXISTS idx_harvest_runs_source_started
  ON harvest_runs(source, started_at DESC);

CREATE TABLE IF NOT EXISTS harvest_state (
  source TEXT PRIMARY KEY CHECK (source IN ('atom', 'oai-pmh')),
  checkpoint TEXT,
  last_success_at TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
