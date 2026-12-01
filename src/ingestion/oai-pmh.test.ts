import { describe, expect, it } from "vitest";
import { parseOaiPmh } from "./oai-pmh";

const sample = `<?xml version="1.0" encoding="UTF-8"?>
<OAI-PMH xmlns="http://www.openarchives.org/OAI/2.0/" xmlns:oai_dc="http://www.openarchives.org/OAI/2.0/oai_dc/" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <ListRecords>
    <record>
      <header>
        <identifier>oai:indrastra.com:123</identifier>
        <datestamp>2026-11-30</datestamp>
        <setSpec>news</setSpec>
      </header>
      <metadata>
        <oai_dc:dc>
          <dc:title>Test article title</dc:title>
          <dc:creator>Test Author</dc:creator>
          <dc:date>2026-11-29</dc:date>
          <dc:description>Test description</dc:description>
          <dc:identifier>https://www.indrastra.com/2026/11/test-article.html</dc:identifier>
          <dc:subject>Technology</dc:subject>
        </oai_dc:dc>
      </metadata>
    </record>
    <resumptionToken>token-next-page</resumptionToken>
  </ListRecords>
</OAI-PMH>`;

describe("parseOaiPmh", () => {
  it("normalizes records with registry source metadata", () => {
    const result = parseOaiPmh(sample, {
      sourceId: "test-oai-source",
      contentType: "journal-article",
      harvestedAt: "2026-12-01T00:00:00.000Z",
    });
    expect(result.error).toBeNull();
    expect(result.resumptionToken).toBe("token-next-page");
    expect(result.articles).toHaveLength(1);
    expect(result.articles[0]).toMatchObject({
      source: "oai-pmh",
      source_id: "test-oai-source",
      content_type: "journal-article",
      title: "Test article title",
      author: "Test Author",
      url: "https://www.indrastra.com/2026/11/test-article.html",
      categories: ["news", "Technology"],
      last_harvested: "2026-12-01T00:00:00.000Z",
    });
  });

  it("keeps the legacy source and content defaults", () => {
    const result = parseOaiPmh(sample, "2026-12-01T00:00:00.000Z");
    expect(result.articles[0].source_id).toBe("indrastra-oai");
    expect(result.articles[0].content_type).toBe("article");
  });

  it("returns OAI-PMH error codes without records", () => {
    const xml = `<OAI-PMH><error code="badArgument">Invalid request</error></OAI-PMH>`;
    const result = parseOaiPmh(xml);
    expect(result.error).toBe("badArgument");
    expect(result.articles).toHaveLength(0);
  });
});
