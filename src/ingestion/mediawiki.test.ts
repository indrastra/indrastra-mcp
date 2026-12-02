import { afterEach, describe, expect, it, vi } from "vitest";
import { enrichWikiPages, parseAndEnrichWikiFeed } from "./mediawiki";
import type { NormalizedArticle } from "./atom";

const wikiArticle = (title: string): NormalizedArticle => ({
  id: `https://wiki.indrastra.com/index.php?title=${encodeURIComponent(title)}`,
  source: "atom",
  source_identifier: title,
  title,
  author: null,
  publication_date: null,
  updated_date: "2026-12-01T08:00:00Z",
  abstract: "RecentChanges summary",
  content: null,
  url: `https://wiki.indrastra.com/index.php?title=${encodeURIComponent(title)}`,
  categories: [],
  ark_identifier: null,
  source_datestamp: "2026-12-01T08:00:00Z",
  last_harvested: "2026-12-01T08:00:00Z",
  content_hash: null,
  source_id: "wiki-indrastra",
  content_type: "wiki-page",
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("MediaWiki page enrichment", () => {
  it("enriches feed pages with revision wikitext and timestamp", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      query: { pages: [{
        title: "IndraStra MCP",
        revisions: [{ timestamp: "2026-12-01T09:10:00Z", slots: { main: { content: "== MCP ==\nActual page content." } } }],
      }] },
    }), { status: 200, headers: { "content-type": "application/json" } }));
    const input = [wikiArticle("IndraStra MCP")];

    const result = await enrichWikiPages(input);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(new URL(String(fetchMock.mock.calls[0][0])).hostname).toBe("wiki.indrastra.com");
    expect(result[0].content).toContain("Actual page content.");
    expect(result[0].updated_date).toBe("2026-12-01T09:10:00Z");
    expect(result[0].abstract).toBe("RecentChanges summary");
  });

  it("leaves missing pages safely un-enriched", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      query: { pages: [{ title: "Missing page", missing: true }] },
    }), { status: 200, headers: { "content-type": "application/json" } }));
    const result = await enrichWikiPages([wikiArticle("Missing page")]);
    expect(result[0].content).toBeNull();
  });

  it("uses the fixed approved API host and safely encodes page titles", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({
      query: { pages: [] },
    }), { status: 200, headers: { "content-type": "application/json" } }));
    await enrichWikiPages([wikiArticle("Unsafe|title")]);
    const requestUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(requestUrl.hostname).toBe("wiki.indrastra.com");
    expect(requestUrl.searchParams.get("titles")).toBe("Unsafe|title");
  });

  it("returns unchanged non-wiki records without network access", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    const article = { ...wikiArticle("Article"), content_type: "article" };
    const result = await enrichWikiPages([article]);
    expect(result[0]).toEqual(article);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
