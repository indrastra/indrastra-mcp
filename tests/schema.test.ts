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
