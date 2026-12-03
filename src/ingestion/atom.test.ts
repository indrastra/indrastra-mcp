import { describe, expect, it } from "vitest";
import { parseFeed } from "./atom";

describe("multi-format feed parser", () => {
  it("parses Atom entries and preserves registry metadata", () => {
    const xml = `<?xml version="1.0"?><feed><entry><id>urn:test:1</id><title>Atom sample</title><link rel="alternate" href="https://indrastra.com/a"/></entry></feed>`;
    const result = parseFeed(xml, { sourceId: "test-atom", contentType: "journal-article", harvestedAt: "2026-12-01T00:00:00Z" });
    expect(result.articles).toHaveLength(1);
    expect(result.articles[0].source).toBe("atom");
    expect(result.articles[0].source_id).toBe("test-atom");
    expect(result.articles[0].content_type).toBe("journal-article");
    expect(result.articles[0].url).toBe("https://indrastra.com/a");
  });

  it("parses RSS 2.0 items and metadata", () => {
    const xml = `<?xml version="1.0"?><rss version="2.0"><channel><item><title>RSS sample</title><link>https://indrastra.com/rss-item</link><guid>urn:test:rss:1</guid><description>Summary text</description><category>Research</category></item></channel></rss>`;
    const result = parseFeed(xml, { sourceId: "test-rss", contentType: "report" });
    expect(result.articles).toHaveLength(1);
    expect(result.articles[0].source).toBe("rss");
    expect(result.articles[0].source_id).toBe("test-rss");
    expect(result.articles[0].content_type).toBe("report");
    expect(result.articles[0].categories).toContain("Research");
  });

  it("parses RSS 1.0 RDF roots with arbitrary prefixes and Dublin Core dates", () => {
    const xml = `<?xml version="1.0"?>
      <r:RDF xmlns:r="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
        xmlns="http://purl.org/rss/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/">
        <item><title>RSS 1.0 item</title><link>https://indrastra.com/rss10</link>
          <dc:creator>Editorial Desk</dc:creator><dc:date>2026-12-02T10:00:00Z</dc:date>
        </item>
      </r:RDF>`;
    const result = parseFeed(xml, { sourceId: "rss10", contentType: "article" });
    expect(result.articles).toHaveLength(1);
    expect(result.articles[0].title).toBe("RSS 1.0 item");
    expect(result.articles[0].author).toBe("Editorial Desk");
    expect(result.articles[0].publication_date).toBe("2026-12-02T10:00:00.000Z");
  });

  it("normalizes MediaWiki RecentChanges Atom revisions to stable page URLs", () => {
    const xml = `<?xml version="1.0"?><feed><entry><id>https://wiki.indrastra.com/index.php?diff=123&amp;oldid=122</id><title>IndraStra MCP</title><link rel="alternate" href="https://wiki.indrastra.com/index.php?diff=123&amp;oldid=122"/><updated>2026-12-01T08:22:19Z</updated><summary>Updated page content</summary></entry></feed>`;
    const result = parseFeed(xml, { sourceId: "wiki-indrastra", contentType: "wiki-page" });
    expect(result.articles).toHaveLength(1);
    expect(result.articles[0].url).toBe("https://wiki.indrastra.com/index.php?title=IndraStra+MCP");
    expect(result.articles[0].source_identifier).toBe("IndraStra MCP");
    expect(result.articles[0].content_type).toBe("wiki-page");
    expect(result.articles[0].content).toBeNull();
    expect(result.articles[0].abstract).toBe("Updated page content");
  });

  it("rejects unrecognized XML", () => {
    expect(() => parseFeed("<unknown/>")).toThrow(/neither recognized Atom nor RSS/);
  });
});
