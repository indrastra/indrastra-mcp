import { describe, expect, it } from "vitest";
import { selectPreferredRecords, shouldReplaceSource } from "./registry";

describe("registered source priority", () => {
  it("allows a refresh from the same source regardless of priority", () => {
    expect(shouldReplaceSource("source-a", "source-a", 20, 50)).toBe(true);
  });

  it("allows lower numeric priority to replace higher numeric priority", () => {
    expect(shouldReplaceSource("source-b", "source-a", 20, 10)).toBe(true);
  });

  it("blocks equal priority from a different source", () => {
    expect(shouldReplaceSource("source-b", "source-a", 10, 10)).toBe(false);
  });

  it("blocks a lower-ranked source from overwriting a higher-ranked source", () => {
    expect(shouldReplaceSource("source-a", "source-b", 10, 20)).toBe(false);
  });
});

describe("canonical record selection by source priority", () => {
  const priorities = new Map([["primary", 5], ["secondary", 20], ["tertiary", 30]]);
  const record = (url: string, source_id: string, title: string) => ({
    url, source: "atom" as const, source_id, title,
  });

  it("selects the highest-priority source for duplicate canonical URLs", () => {
    const selected = selectPreferredRecords([
      record("https://example.org/item", "secondary", "Secondary"),
      record("https://example.org/item", "primary", "Primary"),
    ], priorities);
    expect(selected).toHaveLength(1);
    expect(selected[0].title).toBe("Primary");
  });

  it("keeps the first record when priorities tie", () => {
    const tied = new Map([["first", 10], ["second", 10]]);
    const selected = selectPreferredRecords([
      record("https://example.org/item", "first", "First"),
      record("https://example.org/item", "second", "Second"),
    ], tied);
    expect(selected[0].title).toBe("First");
  });

  it("keeps distinct canonical URLs and uses stable defaults for legacy records", () => {
    const selected = selectPreferredRecords([
      { url: "https://example.org/a", source: "atom" as const, title: "A" },
      { url: "https://example.org/b", source: "oai-pmh" as const, title: "B" },
    ], priorities);
    expect(selected.map((item) => item.url)).toEqual([
      "https://example.org/a", "https://example.org/b",
    ]);
  });
});
