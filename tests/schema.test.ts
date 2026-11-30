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
