-- Full-text search index over the article catalogue.
-- External-content FTS stores the index while articles remains the source of truth.
CREATE VIRTUAL TABLE IF NOT EXISTS articles_fts USING fts5(
  title,
  abstract,
  content,
  categories_json,
  content='articles',
  content_rowid='rowid',
  tokenize='unicode61'
);

CREATE TRIGGER IF NOT EXISTS articles_fts_insert AFTER INSERT ON articles BEGIN
  INSERT INTO articles_fts(rowid, title, abstract, content, categories_json)
  VALUES (new.rowid, new.title, new.abstract, new.content, new.categories_json);
END;

CREATE TRIGGER IF NOT EXISTS articles_fts_delete AFTER DELETE ON articles BEGIN
  INSERT INTO articles_fts(articles_fts, rowid, title, abstract, content, categories_json)
  VALUES ('delete', old.rowid, old.title, old.abstract, old.content, old.categories_json);
END;

CREATE TRIGGER IF NOT EXISTS articles_fts_update AFTER UPDATE ON articles BEGIN
  INSERT INTO articles_fts(articles_fts, rowid, title, abstract, content, categories_json)
  VALUES ('delete', old.rowid, old.title, old.abstract, old.content, old.categories_json);
  INSERT INTO articles_fts(rowid, title, abstract, content, categories_json)
  VALUES (new.rowid, new.title, new.abstract, new.content, new.categories_json);
END;

INSERT INTO articles_fts(articles_fts) VALUES ('rebuild');
