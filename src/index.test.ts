import { describe, expect, it } from "vitest";
import worker from "./index";
import type { Env } from "./utils/env";

const articleRow = {
  id: "test-article-id",
  title: "IndraStra MCP acceptance article",
  author: "Test Author",
  publication_date: "2026-12-02T00:00:00Z",
  updated_date: "2026-12-02T00:00:00Z",
  abstract: "A fixture used to validate MCP retrieval.",
  content: "<p>Full fixture content.</p>",
  url: "https://www.indrastra.com/2026/12/acceptance-article.html",
  categories_json: '["Testing"]',
  source: "atom",
  source_id: "indrastra-blog",
  content_type: "article",
};

function makeEnv(indexedCount = 1): Env {
  const sources = [{
    source_id: "indrastra-blog",
    name: "IndraStra Global",
    source_type: "atom",
    content_type: "article",
    enabled: 1,
  }];
  const db = {
    prepare: (sql: string) => {
      const statement = (values: unknown[] = []) => ({
        async first() {
          if (sql.includes("COUNT(*) AS count FROM articles_fts_docsize")) return { count: indexedCount };
          if (sql.includes("COUNT(*) AS count FROM articles")) return { count: 1 };
          if (sql.includes("SELECT * FROM articles WHERE url")) return articleRow;
          if (sql.includes("SELECT * FROM articles WHERE id")) return articleRow;
          return null;
        },
        async all() {
          if (sql.includes("FROM sources")) return { results: sources };
          if (sql.includes("FROM articles_fts")) return { results: [articleRow] };
          if (sql.includes("FROM articles") && sql.includes("ORDER BY COALESCE")) return { results: [articleRow] };
          if (sql.includes("FROM harvest_runs")) return { results: [] };
          if (sql.includes("FROM harvest_state")) return { results: [] };
          return { results: [] };
        },
        bind: (...nextValues: unknown[]) => statement(nextValues),
      });
      return statement();
    },
  } as unknown as D1Database;
  return { DB: db, MCP_SERVER_NAME: "IndraStra MCP Test", MCP_SERVER_VERSION: "0.1.0", DEPLOYMENT_STAGE: "test" };
}

const ctx = { waitUntil: () => undefined } as unknown as ExecutionContext;

async function postRpc(method: string, id: number, params: Record<string, unknown> = {}) {
  const request = new Request("https://mcp.test/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-11-25",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
  });
  const response = await worker.fetch(request, makeEnv(), ctx);
  const raw = await response.text();
  const dataLine = raw.split("\n").find((line) => line.startsWith("data:"));
  const payloadText = dataLine ? dataLine.slice(5).trim() : raw;
  let payload: Record<string, unknown> | null = null;
  try { payload = JSON.parse(payloadText) as Record<string, unknown>; } catch { /* asserted below */ }
  return { response, payload, raw };
}


describe("MCP tool acceptance", () => {
  it("advertises all five read-only retrieval and status tools", async () => {
    const { response, payload } = await postRpc("tools/list", 10);
    expect(response.status).toBe(200);
    const result = payload?.result as { tools?: Array<{ name: string }> };
    expect(result.tools?.map((tool) => tool.name).sort()).toEqual([
      "get_article",
      "get_harvest_status",
      "get_latest_articles",
      "search_indrastra",
      "server_status",
    ]);
  });

  it("executes server_status and reports the indexed catalogue", async () => {
    const { response, payload } = await postRpc("tools/call", 11, {
      name: "server_status",
      arguments: {},
    });
    expect(response.status).toBe(200);
    const result = payload?.result as { content?: Array<{ text?: string }> };
    expect(JSON.parse(result.content?.[0]?.text ?? "{}")).toMatchObject({
      status: "available",
      index_ready: true,
      indexed_article_count: 1,
    });
  });

  it("executes search_indrastra with source-aware filters", async () => {
    const { response, payload } = await postRpc("tools/call", 12, {
      name: "search_indrastra",
      arguments: { query: "acceptance article", source_id: "indrastra-blog", limit: 5 },
    });
    expect(response.status).toBe(200);
    const result = payload?.result as { content?: Array<{ text?: string }> };
    expect(JSON.parse(result.content?.[0]?.text ?? "{}")).toMatchObject({
      result_count: 1,
      results: [{ title: articleRow.title, source_id: "indrastra-blog" }],
    });
  });

  it("executes get_latest_articles with content-type filtering", async () => {
    const { response, payload } = await postRpc("tools/call", 13, {
      name: "get_latest_articles",
      arguments: { limit: 5, source_id: "indrastra-blog", content_type: "article" },
    });
    expect(response.status).toBe(200);
    const result = payload?.result as { content?: Array<{ text?: string }> };
    expect(JSON.parse(result.content?.[0]?.text ?? "{}")).toMatchObject({
      result_count: 1,
      results: [{ title: articleRow.title, content_type: "article" }],
    });
  });

  it("executes get_article and returns the complete stored content", async () => {
    const { response, payload } = await postRpc("tools/call", 14, {
      name: "get_article",
      arguments: { url: articleRow.url },
    });
    expect(response.status).toBe(200);
    const result = payload?.result as { content?: Array<{ text?: string }> };
    expect(JSON.parse(result.content?.[0]?.text ?? "{}")).toMatchObject({
      found: true,
      article: { id: articleRow.id, content: articleRow.content },
    });
  });

  it("executes get_harvest_status without exposing secrets", async () => {
    const { response, payload } = await postRpc("tools/call", 15, {
      name: "get_harvest_status",
      arguments: { limit: 5 },
    });
    expect(response.status).toBe(200);
    const result = payload?.result as { content?: Array<{ text?: string }> };
    const status = JSON.parse(result.content?.[0]?.text ?? "{}");
    expect(status).toMatchObject({ recent_runs: [], source_state: [] });
    expect(JSON.stringify(status)).not.toMatch(/token|secret|password/i);
  });
});


describe("public service status index accounting", () => {
  it("reports a healthy FTS5 docsize count when the search index is populated", async () => {
    const response = await worker.fetch(
      new Request("https://mcp.test/service-status"),
      makeEnv(1),
      ctx,
    );
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain("Full-text search index records");
    expect(html).toContain("Counts match");
  });

  it("detects populated articles with an empty FTS5 index", async () => {
    const response = await worker.fetch(
      new Request("https://mcp.test/service-status"),
      makeEnv(0),
      ctx,
    );
    const html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain("Full-text search index records");
    expect(html).toContain("Mismatch");
  });
});

describe("MCP API token access control", () => {
  it("requires a bearer token when production authentication is enabled", async () => {
    const env = makeEnv();
    env.MCP_AUTH_REQUIRED = "true";
    const response = await worker.fetch(new Request("https://mcp.test/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 20, method: "tools/list", params: {} }),
    }), env, ctx);
    expect(response.status).toBe(401);
  });

  it("passes browser CORS preflight to the MCP transport before bearer authentication", async () => {
    const env = makeEnv();
    env.MCP_AUTH_REQUIRED = "true";
    const response = await worker.fetch(new Request("https://mcp.test/mcp", {
      method: "OPTIONS",
      headers: {
        Origin: "https://client.example",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type,mcp-protocol-version,authorization",
      },
    }), env, ctx);
    expect(response.status).not.toBe(401);
  });

  it("rejects invalid bearer tokens even when staging permits anonymous access", async () => {
    const env = makeEnv();
    const response = await worker.fetch(new Request("https://mcp.test/mcp", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + "x".repeat(43),
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 21, method: "tools/list", params: {} }),
    }), env, ctx);
    expect(response.status).toBe(401);
  });

  it("enforces the configured daily quota before MCP tool execution", async () => {
    const rawToken = "is_test_" + "a".repeat(43);
    const DB = {
      prepare: (sql: string) => ({
        bind: () => ({
          first: async () => sql.includes("FROM api_tokens")
            ? { id: "token-1", account_id: "account-1", tier: "community" }
            : null,
        }),
      }),
      batch: async () => [],
    } as unknown as D1Database;
    const env = {
      ...makeEnv(),
      DB,
      MCP_COMMUNITY_RATE_LIMITER: { limit: async () => ({ success: true }) },
      COMMUNITY_DAILY_QUOTA: "10000",
    };
    const response = await worker.fetch(new Request("https://mcp.test/mcp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawToken}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 23, method: "tools/list", params: {} }),
    }), env, ctx);
    expect(response.status).toBe(429);
    expect(await response.json()).toMatchObject({ error: "API token daily request quota exceeded. Quota resets at 00:00 UTC." });
  });

  it("enforces the per-token rate limit before MCP tool execution", async () => {
    const rawToken = "is_test_" + "a".repeat(43);
    const DB = {
      prepare: () => ({
        bind: () => ({
          first: async () => ({ id: "token-1", account_id: "account-1", tier: "community" }),
        }),
      }),
    } as unknown as D1Database;
    const env = {
      ...makeEnv(),
      DB,
      MCP_COMMUNITY_RATE_LIMITER: { limit: async () => ({ success: false }) },
    };
    const response = await worker.fetch(new Request("https://mcp.test/mcp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${rawToken}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 22, method: "tools/list", params: {} }),
    }), env, ctx);
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
  });
});

describe("staging harvest maintenance control", () => {
  it("rejects manual harvest requests while maintenance pause is active", async () => {
    const DB = {
      prepare: (sql: string) => ({
        bind: () => ({
          run: async () => ({ success: true, meta: { changes: 1 } }),
          first: async () => sql.includes("COALESCE(json_extract(checkpoint, '$.paused'), 0) AS paused")
            ? { paused: 1, lock_token: null, lock_expires_at: null }
            : null,
        }),
      }),
    } as unknown as D1Database;
    const env = {
      ...makeEnv(),
      DB,
      DEPLOYMENT_STAGE: "staging",
      HARVEST_TRIGGER_TOKEN: "test-harvest-trigger",
    };
    const response = await worker.fetch(new Request("https://mcp.test/admin/harvest", {
      method: "POST",
      headers: { Authorization: "Bearer test-harvest-trigger" },
    }), env, ctx);
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: "Harvest intake is paused for maintenance." });
  });
});

describe("MCP HTTP transport acceptance", () => {
  it("accepts protocol initialization over the deployed /mcp route", async () => {
    const { response, payload, raw } = await postRpc("initialize", 1, {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "IndraStra MCP transport test", version: "1.0.0" },
    });
    expect(response.status).toBe(200);
    expect(payload?.jsonrpc).toBe("2.0");
    expect(payload?.id).toBe(1);
    expect(payload?.result).toMatchObject({
      protocolVersion: "2025-11-25",
      serverInfo: { name: "IndraStra MCP Test", version: "0.1.0" },
      capabilities: { tools: {} },
    });
    expect(raw).not.toContain("Unauthorized");
  });

  it("returns an HTTP method error for GET on the MCP endpoint", async () => {
    const response = await worker.fetch(new Request("https://mcp.test/mcp", { method: "GET" }), makeEnv(), ctx);
    expect(response.status).toBe(405);
  });


  it("renders the public operational status page", async () => {
    const response = await worker.fetch(new Request("https://mcp.test/service-status"), makeEnv(), ctx);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("Service status");
    expect(html).toContain("Article / FTS index row-count parity");
    expect(html).toContain("Enabled ingestion sources");
  });

  it("keeps the health endpoint separate from MCP transport", async () => {
    const response = await worker.fetch(new Request("https://mcp.test/health"), makeEnv(), ctx);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      service: "IndraStra MCP Test",
      status: "available",
      mcp_endpoint: "/mcp",
      stage: "test",
    });
  });
});
