import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DB = sqlite3.connect(":memory:")
DB.row_factory = sqlite3.Row
DB.execute("PRAGMA foreign_keys = ON")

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
INSERT INTO harvest_runs (source, started_at, completed_at, status, records_seen, records_added, records_updated, error_message)
VALUES ('atom', '2026-11-30T06:00:00Z', '2026-11-30T06:05:00Z', 'failed', 0, 0, 0, 'simulated failure')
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

# Registration portal migration is additive and introduces only account/security tables.
DB.executescript((ROOT / "migrations" / "0004_registration_portal.sql").read_text())
DB.executescript((ROOT / "migrations" / "0005_account_daily_quotas.sql").read_text())
DB.executescript((ROOT / "migrations" / "0006_blogger_ingestion_watermark.sql").read_text())
DB.executescript((ROOT / "migrations" / "0007_api_token_expiry.sql").read_text())
DB.executescript((ROOT / "migrations" / "0008_google_oauth.sql").read_text())
DB.executescript((ROOT / "migrations" / "0009_google_oauth_browser_binding.sql").read_text())
DB.executescript((ROOT / "migrations" / "0010_blogger_scan_watermark.sql").read_text())

# The initial watermark is backfilled from the prior run start, not its completion time.
watermark = DB.execute(
    "SELECT ingestion_watermark FROM harvest_state WHERE source='atom' AND source_id='indrastra-blog'"
).fetchone()[0]
assert watermark == "2026-11-30T00:00:00Z", f"Unexpected Blogger ingestion watermark: {watermark}"
assert DB.execute("SELECT ingestion_scan_started_at FROM harvest_state WHERE source='atom' AND source_id='indrastra-blog'").fetchone()[0] is None

portal_tables = {
    row[0] for row in DB.execute(
        "SELECT name FROM sqlite_master WHERE type='table'"
    )
}
assert {
    "accounts", "email_action_tokens", "account_sessions",
    "api_tokens", "api_token_usage", "account_daily_usage", "account_events",
    "google_identities", "google_oauth_transactions",
}.issubset(portal_tables)

account_id = "portal-test-account"
now = "2026-12-02T00:00:00Z"
DB.execute("""
INSERT INTO accounts (
  id, email, full_name, access_purpose, terms_version,
  terms_accepted_at, created_at, updated_at
) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
""", (
    account_id, "researcher@example.org", "Portal Test",
    "Research and retrieval testing", "legal-kit-current", now, now, now,
))
# Email addresses are unique case-insensitively.
try:
    DB.execute("""
    INSERT INTO accounts (
      id, email, full_name, access_purpose, terms_version,
      terms_accepted_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    """, (
        "duplicate-account", "RESEARCHER@example.org", "Duplicate",
        "Test", "legal-kit-current", now, now, now,
    ))
    raise AssertionError("Case-insensitive duplicate email was accepted")
except sqlite3.IntegrityError:
    pass

DB.execute("""
INSERT INTO email_action_tokens (id, account_id, token_hash, purpose, expires_at, created_at)
VALUES ('email-token', ?, 'hash-email', 'verify_email', '2026-12-03T00:00:00Z', ?)
""", (account_id, now))
DB.execute("""
INSERT INTO account_sessions (id, account_id, token_hash, expires_at, created_at, last_seen_at)
VALUES ('session-token', ?, 'hash-session', '2026-12-30T00:00:00Z', ?, ?)
""", (account_id, now, now))
DB.execute("""
INSERT INTO api_tokens (id, account_id, name, token_prefix, token_hash, created_at)
VALUES ('api-token', ?, 'Test token', 'is_test_abc', 'hash-api', ?)
""", (account_id, now))
DB.execute("""
INSERT INTO api_token_usage (token_id, usage_date, request_count, last_request_at)
VALUES ('api-token', '2026-12-02', 3, ?)
""", (now,))
DB.execute("""
INSERT INTO account_daily_usage (account_id, usage_date, request_count, last_request_at)
VALUES (?, '2026-12-02', 3, ?)
""", (account_id, now))
DB.execute("""
INSERT INTO account_events (account_id, event_type, metadata_json, created_at)
VALUES (?, 'test_event', '{}', ?)
""", (account_id, now))
assert DB.execute("SELECT request_count FROM api_token_usage WHERE token_id='api-token'").fetchone()[0] == 3
assert DB.execute("SELECT request_count FROM account_daily_usage WHERE account_id=?", (account_id,)).fetchone()[0] == 3

# Google identity is one-to-one with an account; OAuth transactions are short-lived records.
DB.execute(
    "INSERT INTO google_identities (google_sub, account_id, email_at_link, created_at, last_login_at) VALUES (?, ?, ?, ?, ?)",
    ("google-sub-1", account_id, "researcher@example.org", now, now),
)
DB.execute(
    "INSERT INTO google_oauth_transactions (state_hash, nonce, code_verifier, intent, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)",
    ("state-hash", "nonce", "verifier", "login", now, "2026-12-02T00:10:00Z"),
)
assert DB.execute("SELECT account_id FROM google_identities WHERE google_sub='google-sub-1'").fetchone()[0] == account_id
try:
    DB.execute(
        "INSERT INTO google_identities (google_sub, account_id, email_at_link, created_at, last_login_at) VALUES (?, ?, ?, ?, ?)",
        ("google-sub-2", account_id, "researcher@example.org", now, now),
    )
    raise AssertionError("A second Google identity was linked to the same account")
except sqlite3.IntegrityError:
    pass


# Account deletion cascades credentials/sessions but preserves an anonymized audit event.
DB.execute("DELETE FROM accounts WHERE id=?", (account_id,))
for table in ("email_action_tokens", "account_sessions", "api_tokens", "api_token_usage", "account_daily_usage", "google_identities"):
    assert DB.execute(f"SELECT count(*) FROM {table}").fetchone()[0] == 0, f"{table} did not cascade"
assert DB.execute("SELECT account_id FROM account_events WHERE event_type='test_event'").fetchone()[0] is None

print("Migrations 0003 through 0010 fixture validation: PASS")
print("Preserved article rowids, metadata, content, source/run/state mapping, Blogger ingestion watermark backfill, FTS rebuild, FTS triggers, and portal schema constraints, Google identity uniqueness, OAuth transaction storage, browser-binding migration, and resumable Blogger scan watermark storage.")
