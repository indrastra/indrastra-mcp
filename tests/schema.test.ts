import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("initial D1 schema", () => {
  const schema = readFileSync("migrations/0001_initial.sql", "utf8");

  it("creates the publication catalogue", () => {
    expect(schema).toContain("CREATE TABLE IF NOT EXISTS articles");
    expect(schema).toContain("url TEXT NOT NULL UNIQUE");
  });

  it("tracks harvesting operations and checkpoints", () => {
    expect(schema).toContain("CREATE TABLE IF NOT EXISTS harvest_runs");
    expect(schema).toContain("CREATE TABLE IF NOT EXISTS harvest_state");
  });

  it("allows future ARK enrichment without requiring it", () => {
    expect(schema).toContain("ark_identifier TEXT");
  });
});

describe("FTS5 migration", () => {
  const fts = readFileSync("migrations/0002_articles_fts.sql", "utf8");

  it("creates the external-content search index and maintenance triggers", () => {
    expect(fts).toContain("CREATE VIRTUAL TABLE IF NOT EXISTS articles_fts");
    expect(fts).toContain("content='articles'");
    expect(fts).toContain("articles_fts_insert");
    expect(fts).toContain("articles_fts_update");
    expect(fts).toContain("articles_fts_delete");
    expect(fts).toContain("rebuild");
  });
});


describe("multi-source registry migration", () => {
  const migration = readFileSync("migrations/0003_multi_source_registry.sql", "utf8");

  it("preserves article rowids during source-aware table rebuild", () => {
    expect(migration).toContain("INSERT INTO articles (\n  rowid, id,");
    expect(migration).toContain("FROM articles_legacy;");
  });

  it("drops legacy index names before recreating indexes on rebuilt tables", () => {
    expect(migration).toContain("DROP INDEX IF EXISTS idx_articles_publication_date;");
    expect(migration).toContain("DROP INDEX IF EXISTS idx_articles_source;");
    expect(migration).toContain("DROP INDEX IF EXISTS idx_harvest_runs_source_started;");
    expect(migration).toContain("CREATE INDEX IF NOT EXISTS idx_articles_publication_date ON articles(publication_date DESC);");
    expect(migration).toContain("CREATE INDEX IF NOT EXISTS idx_harvest_runs_source_started ON harvest_runs(source, started_at DESC);");
  });

  it("rebuilds FTS5 after restoring the article catalogue and creates maintenance triggers", () => {
    expect(migration).toContain("INSERT INTO articles_fts(articles_fts) VALUES ('rebuild');");
    expect(migration).toContain("CREATE TRIGGER articles_fts_insert");
    expect(migration).toContain("CREATE TRIGGER articles_fts_update");
    expect(migration).toContain("CREATE TRIGGER articles_fts_delete");
  });
});
