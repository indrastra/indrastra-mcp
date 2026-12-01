import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DB = sqlite3.connect(":memory:")
DB.row_factory = sqlite3.Row

for migration in ("0001_initial.sql", "0002_articles_fts.sql"):
    DB.executescript((ROOT / "migrations" / migration).read_text())

# Populate realistic legacy data, including article rowids and source/run/checkpoint state.
DB.execute("""
INSERT INTO articles (
  id, source, source_identifier, title, author, publication_date, updated_date,
  abstract, content, url, categories_json, ark_identifier, source_datestamp,
  last_harvested, content_hash, created_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
""", (
    "legacy-atom-id", "atom", "entry-001", "Preserved Atom article", "Author",
    "2026-11-30", "2026-12-01", "Abstract preserved", "Full text searchable",
    "https://example.org/atom", '["Research"]', "ark:84818/test",
    "2026-12-01", "2026-12-01T00:00:00Z", "hash-atom", "2026-11-30",
))
atom_rowid = DB.execute("SELECT rowid FROM articles WHERE id='legacy-atom-id'").fetchone()[0]
DB.execute("""
INSERT INTO articles (
  id, source, source_identifier, title, publication_date, abstract, content,
  url, categories_json, last_harvested, content_hash, created_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
""", (
    "legacy-oai-id", "oai-pmh", "oai:record-2", "Preserved OAI record",
    "2026-11-29", "OAI abstract", "OAI searchable content", "https://example.org/oai",
    "[]", "2026-11-30T00:00:00Z", "hash-oai", "2026-11-29",
))
oai_rowid = DB.execute("SELECT rowid FROM articles WHERE id='legacy-oai-id'").fetchone()[0]
DB.execute("""
INSERT INTO harvest_runs (source, started_at, completed_at, status, records_seen, records_added, records_updated, error_message)
VALUES ('atom', '2026-11-30T00:00:00Z', '2026-11-30T00:01:00Z', 'success', 1, 1, 0, NULL)
""")
DB.execute("""
INSERT INTO harvest_state (source, checkpoint, last_success_at, updated_at)
VALUES ('atom', 'start-index=451', '2026-11-30T00:01:00Z', '2026-11-30T00:01:00Z')
""")
DB.commit()

DB.executescript((ROOT / "migrations" / "0003_multi_source_registry.sql").read_text())

# Verify corpus rowids and important metadata/content survive the table rebuild.
rows = DB.execute("SELECT rowid, * FROM articles ORDER BY rowid").fetchall()
assert len(rows) == 2, f"Expected two migrated articles, found {len(rows)}"
assert rows[0]["rowid"] == atom_rowid, "Atom article rowid changed"
assert rows[1]["rowid"] == oai_rowid, "OAI article rowid changed"
assert rows[0]["source_id"] == "indrastra-blog"
assert rows[0]["content_type"] == "article"
assert rows[0]["content"] == "Full text searchable"
assert rows[0]["categories_json"] == '["Research"]'
assert rows[0]["ark_identifier"] == "ark:84818/test"
assert rows[1]["source_id"] == "indrastra-oai"
assert rows[1]["content"] == "OAI searchable content"

# FTS rebuild must include migrated corpus, and triggers must maintain later writes.
assert DB.execute("SELECT count(*) FROM articles_fts").fetchone()[0] == 2
assert DB.execute("SELECT count(*) FROM articles_fts WHERE articles_fts MATCH 'searchable'").fetchone()[0] == 2
DB.execute("""
INSERT INTO articles (id, source, source_id, title, url, content, last_harvested)
VALUES ('new', 'atom', 'indrastra-blog', 'Trigger insert test', 'https://example.org/new', 'trigger phrase', 'now')
""")
assert DB.execute("SELECT count(*) FROM articles_fts WHERE articles_fts MATCH 'trigger'").fetchone()[0] == 1
DB.execute("UPDATE articles SET content='updated trigger phrase' WHERE id='new'")
assert DB.execute("SELECT count(*) FROM articles_fts WHERE articles_fts MATCH 'updated'").fetchone()[0] == 1
DB.execute("DELETE FROM articles WHERE id='new'")
assert DB.execute("SELECT count(*) FROM articles_fts WHERE articles_fts MATCH 'updated'").fetchone()[0] == 0

# Source/run/state migration integrity.
source_ids = {row[0] for row in DB.execute("SELECT source_id FROM sources")}
assert {"indrastra-blog", "indrastra-oai", "wiki-indrastra"}.issubset(source_ids)
wiki = DB.execute("SELECT enabled FROM sources WHERE source_id='wiki-indrastra'").fetchone()
assert wiki[0] == 0, "Wiki source must remain disabled until enrichment validation"
run = DB.execute("SELECT source_id, status, records_seen FROM harvest_runs").fetchone()
assert run["source_id"] == "indrastra-blog" and run["status"] == "success" and run["records_seen"] == 1
state = DB.execute("SELECT source_id, checkpoint FROM harvest_state").fetchone()
assert state["source_id"] == "indrastra-blog" and state["checkpoint"] == "start-index=451"

print("Migration 0003 fixture validation: PASS")
print("Preserved article rowids, metadata, content, source/run/state mapping, FTS rebuild, and FTS triggers.")
