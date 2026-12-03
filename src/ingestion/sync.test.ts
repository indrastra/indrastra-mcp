import { afterEach, describe, expect, it, vi } from "vitest";
import { parseAtomFeed } from "./atom";
import { parseOaiPmh } from "./oai-pmh";
import { fetchRegistryFeed, fetchRegistryOai, fetchRegistryResponse, getRegistryCheckpoint, harvestRegistryFeed, setRegistryCheckpoint, upsertArticlesBatch, validateRegistryEndpoint } from "./sync";

afterEach(() => vi.restoreAllMocks());

describe("Atom parser", () => {
  it("normalizes entry metadata and next-page link", () => {
    const xml = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><link rel="next" href="https://example.com/page2"/><entry><id>tag:test:1</id><title>Test article</title><published>2026-11-01</published><updated>2026-11-02</updated><author><name>Author A</name></author><link rel="alternate" href="https://example.com/article"/><category term="Energy"/></entry></feed>`;
    const result = parseAtomFeed(xml);
    expect(result.articles).toHaveLength(1);
    expect(result.articles[0].title).toBe("Test article");
    expect(result.articles[0].url).toBe("https://example.com/article");
    expect(result.articles[0].categories).toContain("Energy");
    expect(result.nextUrl).toBe("https://example.com/page2");
  });
});

describe("OAI-PMH parser", () => {
  it("normalizes Dublin Core metadata and resumption token", () => {
    const xml = `<?xml version="1.0"?><OAI-PMH xmlns="http://www.openarchives.org/OAI/2.0/"><ListRecords><record><header><identifier>oai:test:1</identifier><datestamp>2026-11-02</datestamp><setSpec>Energy</setSpec></header><metadata><oai_dc:dc xmlns:oai_dc="http://www.openarchives.org/OAI/2.0/oai_dc/" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Test article</dc:title><dc:creator>Author A</dc:creator><dc:date>2026-11-02</dc:date><dc:identifier>https://example.com/article</dc:identifier><dc:description>Full article text here</dc:description><dc:subject>Natural Gas</dc:subject><dc:subject>Energy</dc:subject></oai_dc:dc></metadata></record><resumptionToken>next</resumptionToken></ListRecords></OAI-PMH>`;
    const result = parseOaiPmh(xml);
    expect(result.articles).toHaveLength(1);
    expect(result.articles[0].source_identifier).toBe("oai:test:1");
    expect(result.articles[0].abstract).toBe("Full article text here");
    expect(result.articles[0].content).toBe("Full article text here");
    expect(result.articles[0].categories).toContain("Natural Gas");
    expect(result.resumptionToken).toBe("next");
  });

  it("reports OAI-PMH errors without throwing", () => {
    const result = parseOaiPmh(`<OAI-PMH><error code="badVerb">bad</error></OAI-PMH>`);
    expect(result.error).toBe("badVerb");
  });
});

import { parseFeed, type NormalizedArticle } from "./atom";

describe("Generic feed parser", () => {
  it("parses RSS and assigns registry metadata", () => {
    const xml = `<rss version="2.0"><channel><title>Example</title><item><title>RSS article</title><link>https://example.com/rss-article</link><guid>item-1</guid><description>Summary</description><pubDate>Mon, 02 Nov 2026 00:00:00 GMT</pubDate><category>Research</category></item></channel></rss>`;
    const page = parseFeed(xml, { sourceId: "research-feed", contentType: "report" });
    expect(page.articles).toHaveLength(1);
    expect(page.articles[0].source).toBe("rss");
    expect(page.articles[0].source_id).toBe("research-feed");
    expect(page.articles[0].content_type).toBe("report");
    expect(page.articles[0].categories).toContain("Research");
  });

  it("parses Atom and assigns source metadata", () => {
    const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>entry-1</id><title>Wiki page</title><link rel="alternate" href="https://wiki.example.com/page"/><updated>2026-11-02</updated></entry></feed>`;
    const page = parseFeed(xml, { sourceId: "wiki-source", contentType: "wiki-page" });
    expect(page.articles[0].source_id).toBe("wiki-source");
    expect(page.articles[0].content_type).toBe("wiki-page");
  });
});

describe("registry endpoint security", () => {
  it("accepts HTTPS endpoints on approved IndraStra hosts", () => {
    expect(validateRegistryEndpoint("https://www.indrastra.com/feed").hostname).toBe("www.indrastra.com");
    expect(validateRegistryEndpoint("https://wiki.indrastra.com/api.php").hostname).toBe("wiki.indrastra.com");
    expect(validateRegistryEndpoint("https://oai.indrastra.com/").hostname).toBe("oai.indrastra.com");
    expect(validateRegistryEndpoint("https://www.blogger.com/feeds/1461303524738926686/posts/default?alt=atom").hostname).toBe("www.blogger.com");
  });

  it("rejects non-HTTPS endpoints", () => {
    expect(() => validateRegistryEndpoint("http://www.indrastra.com/feed")).toThrow(/HTTPS/);
  });

  it("rejects hosts outside the IndraStra allowlist", () => {
    expect(() => validateRegistryEndpoint("https://attacker.example/feed")).toThrow(/approved IndraStra host/);
  });

  it("rejects credentials embedded in endpoint URLs", () => {
    expect(() => validateRegistryEndpoint("https://user:password@www.indrastra.com/feed")).toThrow(/approved IndraStra host/);
  });

  it("rejects malformed URLs", () => {
    expect(() => validateRegistryEndpoint("not-a-url")).toThrow();
  });
});

describe("registry fetch redirect policy", () => {
  it("rejects redirects without following them", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, {
      status: 302,
      headers: { location: "https://attacker.example/redirect" },
    }));

    await expect(fetchRegistryResponse("https://wiki.indrastra.com/api.php", {}))
      .rejects.toThrow("Registry endpoint redirects are not allowed.");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://wiki.indrastra.com/api.php",
      expect.objectContaining({ redirect: "manual" }),
    );
  });

  it("allows a successful response from an approved endpoint", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("ok", { status: 200 }));
    const response = await fetchRegistryResponse("https://wiki.indrastra.com/api.php", {});
    await expect(response.text()).resolves.toBe("ok");
  });
});


describe("registry response budgets", () => {
  it("reduces Blogger page size and retries when a feed exceeds 1 MB", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(null, {
        status: 200,
        headers: { "content-type": "application/atom+xml", "content-length": "1200000" },
      }))
      .mockResolvedValueOnce(new Response("<feed><entry><title>empty page marker</title></entry></feed>", {
        status: 200,
        headers: { "content-type": "application/atom+xml" },
      }));

    const xml = await fetchRegistryFeed(
      "https://www.blogger.com/feeds/1461303524738926686/posts/default?alt=atom&max-results=10",
    );

    expect(xml).toBe("<feed><entry><title>empty page marker</title></entry></feed>");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain("max-results=10");
    expect(String(fetchMock.mock.calls[1][0])).toContain("max-results=5");
    expect(fetchMock.mock.calls.every((call) => (call[1] as RequestInit).redirect === "manual")).toBe(true);
  });

  it("reduces the default Blogger page size all the way to one item", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(null, { status: 200, headers: { "content-type": "application/atom+xml", "content-length": "1200000" } }))
      .mockResolvedValueOnce(new Response(null, { status: 200, headers: { "content-type": "application/atom+xml", "content-length": "1200000" } }))
      .mockResolvedValueOnce(new Response(null, { status: 200, headers: { "content-type": "application/atom+xml", "content-length": "1200000" } }))
      .mockResolvedValueOnce(new Response(null, { status: 200, headers: { "content-type": "application/atom+xml", "content-length": "1200000" } }))
      .mockResolvedValueOnce(new Response(null, { status: 200, headers: { "content-type": "application/atom+xml", "content-length": "1200000" } }))
      .mockResolvedValueOnce(new Response("<feed><entry><title>single item</title></entry></feed>", {
        status: 200, headers: { "content-type": "application/atom+xml" },
      }));

    const xml = await fetchRegistryFeed("https://www.indrastra.com/feeds/posts/default?alt=atom");

    expect(xml).toContain("single item");
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(fetchMock.mock.calls.map(([url]) => new URL(String(url)).searchParams.get("max-results")))
      .toEqual(["50", "25", "12", "6", "3", "1"]);
  });

  it("uses updated-min after Blogger archive completion and follows incremental pages", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(
        `<feed><entry><title>empty page marker</title></entry><link rel="next" href="https://www.blogger.com/feeds/1461303524738926686/posts/default?alt=atom&amp;start-index=51&amp;max-results=50"/></feed>`,
        { status: 200, headers: { "content-type": "application/atom+xml" } },
      ))
      .mockResolvedValueOnce(new Response("<feed><entry><title>empty page marker</title></entry></feed>", {
        status: 200, headers: { "content-type": "application/atom+xml" },
      }));
    const DB = {
      prepare: (sql: string) => ({
        bind: (...values: unknown[]) => ({
          first: async () => {
            if (sql.includes("SELECT checkpoint FROM harvest_state")) return { checkpoint: "DONE" };
            if (sql.includes("SELECT ingestion_watermark FROM harvest_state")) return { ingestion_watermark: "2026-12-02T17:58:00.000Z" };
            return null;
          },
          all: async () => ({ results: [] }),
          run: async () => ({ success: true, meta: { last_row_id: 7, changes: 1 } }),
        }),
      }),
      batch: async () => [],
    } as unknown as D1Database;
    const result = await harvestRegistryFeed({
      DB,
    } as never, "indrastra-blog", "atom",
    "https://www.blogger.com/feeds/1461303524738926686/posts/default?alt=atom",
    "article");
    expect(result.pages).toBe(2);
    const firstUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(firstUrl.searchParams.get("updated-min")).toBe("2026-12-02T17:57:00.000Z");
    expect(firstUrl.searchParams.get("max-results")).toBe("50");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("persists the run-start watermark only after a successful incremental harvest", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-03T00:00:00.000Z"));
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(
      "<feed><entry><title>incremental update</title></entry></feed>",
      { status: 200, headers: { "content-type": "application/atom+xml" } },
    ));
    const statements: Array<{ sql: string; values: unknown[] }> = [];
    const DB = {
      prepare: (sql: string) => ({
        bind: (...values: unknown[]) => ({
          first: async () => {
            if (sql.includes("SELECT checkpoint FROM harvest_state")) return { checkpoint: "DONE" };
            if (sql.includes("SELECT ingestion_watermark FROM harvest_state")) return { ingestion_watermark: "2026-12-02T17:58:00.000Z" };
            return null;
          },
          all: async () => ({ results: [] }),
          run: async () => {
            statements.push({ sql, values });
            return { success: true, meta: { last_row_id: 8, changes: 1 } };
          },
        }),
      }),
      batch: async () => [],
    } as unknown as D1Database;

    try {
      await harvestRegistryFeed({ DB } as never, "indrastra-blog", "atom",
        "https://www.blogger.com/feeds/1461303524738926686/posts/default?alt=atom", "article");
      const watermarkWrite = statements.find(({ sql }) => sql.includes("ingestion_watermark=CASE"));
      expect(watermarkWrite).toBeDefined();
      expect(watermarkWrite?.sql).toContain("excluded.ingestion_watermark IS NULL THEN harvest_state.ingestion_watermark ELSE excluded.ingestion_watermark END");
      expect(watermarkWrite?.values).toContain("2026-12-03T00:00:00.000Z");
      expect(watermarkWrite?.values).toContain("2026-12-03T00:00:00.000Z");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the original logical scan watermark when a capped Blogger scan resumes", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-03T06:00:00.000Z"));
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(
      '<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><entry><id>tag:test:continuation</id><title>Final continuation page</title><published>2026-12-03</published><updated>2026-12-03T06:00:00Z</updated><link rel="alternate" href="https://www.indrastra.com/2026/12/continuation.html"/></entry></feed>',
      { status: 200, headers: { "content-type": "application/atom+xml" } },
    ));
    const statements: Array<{ sql: string; values: unknown[] }> = [];
    const DB = {
      prepare: (sql: string) => ({
        bind: (...values: unknown[]) => ({
          first: async () => {
            if (sql.includes("SELECT checkpoint FROM harvest_state")) return { checkpoint: "https://www.blogger.com/feeds/1461303524738926686/posts/default?start-index=401&max-results=50" };
            if (sql.includes("SELECT ingestion_scan_started_at FROM harvest_state")) return { ingestion_scan_started_at: "2026-12-03T00:00:00.000Z" };
            if (sql.includes("SELECT ingestion_watermark FROM harvest_state")) return { ingestion_watermark: "2026-12-02T18:00:00.000Z" };
            return null;
          },
          all: async () => ({ results: [] }),
          run: async () => {
            statements.push({ sql, values });
            return { success: true, meta: { last_row_id: 10, changes: 1 } };
          },
        }),
      }),
      batch: async () => [],
    } as unknown as D1Database;

    try {
      const result = await harvestRegistryFeed({ DB } as never, "indrastra-blog", "atom",
        "https://www.blogger.com/feeds/1461303524738926686/posts/default?alt=atom", "article");
      expect(result.checkpoint).toBeNull();
      const completionWrite = statements.find(({ sql }) => sql.includes("ingestion_watermark=CASE"));
      expect(completionWrite?.values).toContain("2026-12-03T00:00:00.000Z");
      expect(completionWrite?.values).toContain(null);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not advance the Blogger ingestion watermark when a feed request fails", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("temporary failure", { status: 503 }));
    const statements: string[] = [];
    const DB = {
      prepare: (sql: string) => ({
        bind: (..._values: unknown[]) => ({
          first: async () => {
            if (sql.includes("SELECT checkpoint FROM harvest_state")) return { checkpoint: "DONE" };
            if (sql.includes("SELECT ingestion_watermark FROM harvest_state")) return { ingestion_watermark: "2026-12-02T17:58:00.000Z" };
            return null;
          },
          all: async () => ({ results: [] }),
          run: async () => {
            statements.push(sql);
            return { success: true, meta: { last_row_id: 9, changes: 1 } };
          },
        }),
      }),
      batch: async () => [],
    } as unknown as D1Database;

    await expect(harvestRegistryFeed({ DB } as never, "indrastra-blog", "atom",
      "https://www.blogger.com/feeds/1461303524738926686/posts/default?alt=atom", "article"))
      .rejects.toThrow("Registry feed HTTP 503");
    expect(statements.some((sql) => sql.includes("ingestion_watermark=CASE"))).toBe(false);
  });

  it("rejects an OAI-PMH response whose declared size exceeds 8 MB", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, {
      status: 200,
      headers: { "content-type": "application/xml", "content-length": "8000001" },
    }));

    await expect(fetchRegistryOai(
      "https://oai.indrastra.com/?verb=ListRecords&metadataPrefix=oai_dc",
    )).rejects.toThrow("Registry OAI-PMH response exceeds the 8 MB safety limit.");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("enforces the OAI-PMH 8 MB limit while streaming when content-length is absent", async () => {
    const oversized = new Uint8Array(8_000_001);
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(oversized, {
      status: 200,
      headers: { "content-type": "application/xml" },
    }));

    await expect(fetchRegistryOai(
      "https://oai.indrastra.com/?verb=ListRecords&metadataPrefix=oai_dc",
    )).rejects.toThrow("Registry OAI-PMH response exceeds the 8 MB safety limit.");
  });
});


describe("content-hash upsert idempotency", () => {
  function createDatabase(initial: Array<{ url: string; content_hash: string; source: string; source_id: string }> = []) {
    const records = new Map(initial.map((row) => [row.url, { ...row }]));
    const priorities = [
      { source_id: "primary", priority: 1 },
      { source_id: "indrastra-blog", priority: 10 },
      { source_id: "secondary", priority: 20 },
    ];
    const batches: unknown[][] = [];
    const DB = {
      prepare(sql: string) {
        const statement = (values: unknown[] = []) => ({
          sql,
          values,
          async all() {
            if (sql.startsWith("SELECT source_id, priority FROM sources")) {
              return { results: priorities };
            }
            if (sql.startsWith("SELECT url, content_hash, source, source_id FROM articles")) {
              return {
                results: (values as string[])
                  .map((url) => records.get(url))
                  .filter((row): row is NonNullable<typeof row> => Boolean(row)),
              };
            }
            throw new Error("Unexpected query in idempotency test: " + sql);
          },
          bind: (...nextValues: unknown[]) => statement(nextValues),
        });
        return statement();
      },
      async batch(statements: Array<{ values: unknown[] }>) {
        for (const statement of statements) {
          batches.push(statement.values);
          const [id, source, source_id, content_type, source_identifier, title, author,
            publication_date, updated_date, abstract, content, url, categories_json,
            ark_identifier, source_datestamp, last_harvested, content_hash] = statement.values;
          records.set(String(url), {
            url: String(url),
            content_hash: String(content_hash),
            source: String(source),
            source_id: String(source_id),
          });
          void [id, content_type, source_identifier, title, author, publication_date,
            updated_date, abstract, content, categories_json, ark_identifier,
            source_datestamp, last_harvested];
        }
      },
    };
    return { DB: DB as never, records, batches };
  }

  function article(title: string, content: string, sourceId = "indrastra-blog"): NormalizedArticle {
    return {
      id: "unused",
      source: "atom",
      source_id: sourceId,
      content_type: "article",
      source_identifier: null,
      title,
      author: null,
      publication_date: "2026-12-02T00:00:00Z",
      updated_date: "2026-12-02T00:00:00Z",
      abstract: null,
      content,
      url: "https://www.indrastra.com/2026/12/example.html",
      categories: ["Research"],
      ark_identifier: null,
      source_datestamp: null,
      last_harvested: "2026-12-02T00:00:00Z",
      content_hash: null,
    };
  }

  it("adds once and treats an identical repeat harvest as unchanged", async () => {
    const db = createDatabase();
    const env = { DB: db.DB } as never;
    const record = article("Example", "<p>Original content</p>");

    await expect(upsertArticlesBatch(env, [record])).resolves.toMatchObject({
      seen: 1, added: 1, updated: 0, unchanged: 0,
    });
    await expect(upsertArticlesBatch(env, [record])).resolves.toMatchObject({
      seen: 1, added: 0, updated: 0, unchanged: 1,
    });
    expect(db.batches).toHaveLength(1);
    expect(db.records.size).toBe(1);
  });

  it("updates changed content from the same source without creating a duplicate", async () => {
    const db = createDatabase();
    const env = { DB: db.DB } as never;

    await upsertArticlesBatch(env, [article("Example", "<p>Original content</p>")]);
    await expect(upsertArticlesBatch(env, [article("Example", "<p>Revised content</p>")])).resolves.toMatchObject({
      seen: 1, added: 0, updated: 1, unchanged: 0,
    });
    expect(db.records.size).toBe(1);
    expect(db.batches).toHaveLength(2);
  });

  it("does not let a lower-priority source overwrite the preferred source", async () => {
    const db = createDatabase([{
      url: "https://www.indrastra.com/2026/12/example.html",
      content_hash: "existing-hash",
      source: "atom",
      source_id: "primary",
    }]);
    const env = { DB: db.DB } as never;

    await expect(upsertArticlesBatch(env, [article("Competing copy", "<p>Other content</p>", "secondary")])).resolves.toMatchObject({
      seen: 1, added: 0, updated: 0, unchanged: 1,
    });
    expect(db.batches).toHaveLength(0);
    expect(db.records.get("https://www.indrastra.com/2026/12/example.html")?.source_id).toBe("primary");
  });
});

describe("source-isolated Atom checkpoints", () => {
  it("reads a checkpoint using both source type and source ID", async () => {
    const calls: unknown[][] = [];
    const db = {
      prepare: (sql: string) => ({
        bind: (...args: unknown[]) => ({
          first: async () => {
            calls.push([sql, ...args]);
            return { checkpoint: "page-token" };
          },
        }),
      }),
    } as never;
    await expect(getRegistryCheckpoint({ DB: db } as never, "atom", "feed-one")).resolves.toBe("page-token");
    expect(calls[0][1]).toBe("atom");
    expect(calls[0][2]).toBe("feed-one");
  });

  it("writes checkpoints independently for each source ID", async () => {
    const calls: unknown[][] = [];
    const db = {
      prepare: (sql: string) => ({
        bind: (...args: unknown[]) => ({
          run: async () => { calls.push([sql, ...args]); },
        }),
      }),
    } as never;
    await setRegistryCheckpoint({ DB: db } as never, "atom", "feed-one", "cursor-one");
    await setRegistryCheckpoint({ DB: db } as never, "atom", "feed-two", "cursor-two");
    expect(calls).toHaveLength(2);
    expect(calls[0].slice(1, 4)).toEqual(["atom", "feed-one", "cursor-one"]);
    expect(calls[1].slice(1, 4)).toEqual(["atom", "feed-two", "cursor-two"]);
  });
});


describe("Blogger edits during an incremental harvest", () => {
  it("re-harvests an article edited after its page was read but before the run completed", async () => {
    vi.useFakeTimers();
    const runStartedAt = "2026-12-03T00:00:00.000Z";
    vi.setSystemTime(new Date(runStartedAt));

    const articleUrl = "https://www.indrastra.com/2026/12/watermark-race-test.html";
    const feed = (body: string, updated: string) => `<feed xmlns="http://www.w3.org/2005/Atom">
      <entry>
        <id>tag:indrastra.com,2026:watermark-race-test</id>
        <title>Watermark race test</title>
        <updated>${updated}</updated>
        <link rel="alternate" href="${articleUrl}"/>
        <content type="html">&lt;p&gt;${body}&lt;/p&gt;</content>
      </entry>
    </feed>`;

    let editedDuringFirstRun = false;
    let fetchCount = 0;
    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      requestedUrls.push(String(input));
      const body = fetchCount++ === 0
        ? feed("Original version", "2026-12-02T23:59:00.000Z")
        : feed("Edited while the previous harvest was running", "2026-12-03T00:00:20.000Z");
      return new Response(body, { status: 200, headers: { "content-type": "application/atom+xml" } });
    });

    let watermark = "2026-12-02T17:58:00.000Z";
    let storedArticle: { url: string; content_hash: string; source: string; source_id: string } | null = null;
    let runId = 0;
    const DB = {
      prepare(sql: string) {
        const statement = (values: unknown[] = []) => ({
          values,
          bind: (...nextValues: unknown[]) => statement(nextValues),
          first: async () => {
            if (sql.includes("SELECT checkpoint FROM harvest_state")) return { checkpoint: "DONE" };
            if (sql.includes("SELECT ingestion_watermark FROM harvest_state")) return { ingestion_watermark: watermark };
            return null;
          },
          all: async () => {
            if (sql.startsWith("SELECT source_id, priority FROM sources")) {
              return { results: [{ source_id: "indrastra-blog", priority: 10 }] };
            }
            if (sql.startsWith("SELECT url, content_hash, source, source_id FROM articles")) {
              return {
                results: storedArticle && values.includes(storedArticle.url) ? [storedArticle] : [],
              };
            }
            return { results: [] };
          },
          run: async () => {
            if (sql.includes("INSERT INTO harvest_runs")) {
              runId++;
              return { success: true, meta: { last_row_id: runId, changes: 1 } };
            }
            if (sql.includes("ingestion_watermark=CASE")) {
              watermark = String(values[4]);
            }
            return { success: true, meta: { last_row_id: runId, changes: 1 } };
          },
        });
        return statement();
      },
      batch: async (statements: Array<{ values: unknown[] }>) => {
        for (const statement of statements) {
          const values = statement.values;
          storedArticle = {
            url: String(values[11]),
            content_hash: String(values[16]),
            source: String(values[1]),
            source_id: String(values[2]),
          };
        }
        // The publisher edits the post after this run has fetched its page,
        // but before the run persists its successful completion watermark.
        if (!editedDuringFirstRun) {
          editedDuringFirstRun = true;
          vi.setSystemTime(new Date("2026-12-03T00:00:30.000Z"));
        }
      },
    } as unknown as D1Database;

    try {
      const endpoint = "https://www.blogger.com/feeds/1461303524738926686/posts/default?alt=atom";
      const first = await harvestRegistryFeed({ DB } as never, "indrastra-blog", "atom", endpoint, "article");
      expect(first.added).toBe(1);
      expect(watermark).toBe(runStartedAt);

      // The article has changed in Blogger while the first harvest was still running.
      vi.setSystemTime(new Date("2026-12-03T00:02:00.000Z"));
      const second = await harvestRegistryFeed({ DB } as never, "indrastra-blog", "atom", endpoint, "article");

      expect(second.updated).toBe(1);
      expect(second.added).toBe(0);
      expect((storedArticle as { url: string; content_hash: string; source: string; source_id: string } | null)?.url).toBe(articleUrl);
      expect(requestedUrls).toHaveLength(2);
      expect(new URL(requestedUrls[0]).searchParams.get("updated-min")).toBe("2026-12-02T17:57:00.000Z");
      expect(new URL(requestedUrls[1]).searchParams.get("updated-min")).toBe("2026-12-02T23:59:00.000Z");
      expect(watermark).toBe("2026-12-03T00:02:00.000Z");
    } finally {
      vi.useRealTimers();
    }
  });
});
