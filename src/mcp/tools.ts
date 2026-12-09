import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Env } from "../utils/env";

type ArticleRow = {
  id: string;
  title: string;
  author: string | null;
  publication_date: string | null;
  abstract: string | null;
  url: string;
  categories_json: string;
  source: string;
  source_id?: string;
  content_type?: string;
};

function serializeArticle(row: ArticleRow) {
  let categories: string[] = [];
  try {
    const parsed: unknown = JSON.parse(row.categories_json || "[]");
    if (Array.isArray(parsed)) {
      categories = parsed.filter((item): item is string => typeof item === "string");
    }
  } catch {
    categories = [];
  }

  return {
    id: row.id,
    title: row.title,
    author: row.author,
    publication_date: row.publication_date,
    abstract: row.abstract?.slice(0, 900) ?? null,
    url: row.url,
    categories,
    source: row.source,
    source_id: row.source_id ?? null,
    content_type: row.content_type ?? null,
  };
}

export function registerTools(server: McpServer, env: Env): void {
  server.registerTool(
    "server_status",
    {
      title: "Service status",
      annotations: { readOnlyHint: true, destructiveHint: false },
      description: "Return basic service status and configured publication sources. Does not expose credentials or infrastructure identifiers.",
      inputSchema: z.object({}),
    },
    async () => {
      let indexReady = false;
      let articleCount = 0;
      let registrySources: unknown[] = [];
      try {
        const row = await env.DB.prepare("SELECT COUNT(*) AS count FROM articles").first<{ count: number }>();
        const fts = await env.DB.prepare("SELECT COUNT(*) AS count FROM articles_fts").first<{ count: number }>();
        if (row && fts) {
          indexReady = true;
          articleCount = Number(row.count ?? 0);
        }
        const sourceRows = await env.DB.prepare("SELECT source_id, name, source_type, content_type, enabled FROM sources ORDER BY priority, source_id").all();
        registrySources = sourceRows.results;
      } catch {
        // The D1 binding may exist before the initial migration has been applied.
      }

      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            service: env.MCP_SERVER_NAME ?? "IndraStra MCP",
            version: env.MCP_SERVER_VERSION ?? "0.1.0",
            status: indexReady ? "available" : "degraded",
            deployment_stage: env.DEPLOYMENT_STAGE ?? "development",
            database_binding_available: Boolean(env.DB),
            index_ready: indexReady,
            fts_ready: indexReady,
            indexed_article_count: articleCount,
            sources: registrySources,
            note: "A ready index only confirms that the article table is accessible. Feed synchronization and production deployment are tracked separately.",
          }, null, 2),
        }],
      };
    },
  );

  server.registerTool(
    "search_indrastra",
    {
      title: "Search IndraStra publications",
      annotations: { readOnlyHint: true, destructiveHint: false },
      description: "Search the indexed IndraStra publication catalogue by title, abstract, content, or category. Returns source URLs and available metadata.",
      inputSchema: z.object({
        query: z.string().trim().min(2).max(200).describe("Keywords or a research question to search in IndraStra publications."),
        limit: z.number().int().min(1).max(20).default(5),
        source_id: z.string().trim().min(1).max(100).optional().describe("Filter by registered source ID."),
        content_type: z.string().trim().min(1).max(100).optional().describe("Filter by content type, such as article or wiki-page."),
      }),
    },
    async ({ query, limit, source_id, content_type }) => {
      const tokens = (query.match(/[A-Za-z0-9][A-Za-z0-9'-]{1,}/g) ?? []).slice(0, 12);
      if (!tokens.length) {
        return {
          content: [{
            type: "text",
            text: JSON.stringify({ query, result_count: 0, results: [], message: "No searchable terms were found in the query." }, null, 2),
          }],
        };
      }
      const matchQuery = tokens.map((token) => `"${token.replace(/"/g, '""')}"`).join(" OR ");
      const filters: string[] = [];
      const bindings: (string | number)[] = [matchQuery];
      if (source_id) { filters.push("a.source_id = ?"); bindings.push(source_id); }
      if (content_type) { filters.push("a.content_type = ?"); bindings.push(content_type); }
      const where = filters.length ? ` AND ${filters.join(" AND ")}` : "";
      bindings.push(limit);
      const { results } = await env.DB.prepare(
        `SELECT a.id, a.title, a.author, a.publication_date, a.abstract, a.url, a.categories_json, a.source, a.source_id, a.content_type
         FROM articles_fts
         JOIN articles AS a ON a.rowid = articles_fts.rowid
         WHERE articles_fts MATCH ?${where}
         ORDER BY bm25(articles_fts, 5.0, 2.0, 1.0, 0.5)
         LIMIT ?`,
      ).bind(...bindings).all<ArticleRow>();

      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            query,
            source_id: source_id ?? null,
            content_type: content_type ?? null,
            result_count: results.length,
            results: results.map(serializeArticle),
            message: results.length ? undefined : "No matching IndraStra publications were found in the indexed catalogue.",
          }, null, 2),
        }],
      };
    },
  );

  server.registerTool(
    "get_article",
    {
      title: "Retrieve an article",
      annotations: { readOnlyHint: true, destructiveHint: false },
      description: "Retrieve one IndraStra publication by its canonical URL or internal record identifier.",
      inputSchema: z.object({
        url: z.string().url().optional(),
        record_id: z.string().min(1).max(200).optional(),
      }).refine((value) => Boolean(value.url) !== Boolean(value.record_id), {
        message: "Provide exactly one of url or record_id.",
      }),
    },
    async ({ url, record_id }) => {
      const statement = url
        ? env.DB.prepare("SELECT * FROM articles WHERE url = ? LIMIT 1").bind(url)
        : env.DB.prepare("SELECT * FROM articles WHERE id = ? LIMIT 1").bind(record_id);

      // Return the complete stored source content. Do not silently truncate articles:
      // clients need the full HTML/wikitext, including tables, images and MathJax.
      const article = await statement.first<Record<string, unknown>>();
      return {
        content: [{
          type: "text",
          text: JSON.stringify(
            article
              ? { found: true, article }
              : { found: false, message: "No matching IndraStra publication exists in the indexed catalogue." },
            null,
            2,
          ),
        }],
      };
    },
  );

  server.registerTool(
    "get_latest_articles",
    {
      title: "Get latest articles",
      annotations: { readOnlyHint: true, destructiveHint: false },
      description: "List the latest indexed IndraStra publications with canonical URLs and available metadata.",
      inputSchema: z.object({
        limit: z.number().int().min(1).max(20).default(10),
        source_id: z.string().trim().min(1).max(100).optional(),
        content_type: z.string().trim().min(1).max(100).optional(),
      }),
    },
    async ({ limit, source_id, content_type }) => {
      const conditions: string[] = [];
      const bindings: (string | number)[] = [];
      if (source_id) { conditions.push("source_id = ?"); bindings.push(source_id); }
      if (content_type) { conditions.push("content_type = ?"); bindings.push(content_type); }
      const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
      bindings.push(limit);
      const { results } = await env.DB.prepare(
        `SELECT id, title, author, publication_date, abstract, url, categories_json, source, source_id, content_type
         FROM articles ${where}
         ORDER BY COALESCE(publication_date, updated_date) DESC
         LIMIT ?`,
      ).bind(...bindings).all<ArticleRow>();

      return {
        content: [{
          type: "text",
          text: JSON.stringify({ source_id: source_id ?? null, content_type: content_type ?? null, result_count: results.length, results: results.map(serializeArticle) }, null, 2),
        }],
      };
    },
  );

  server.registerTool(
    "get_harvest_status",
    {
      title: "Harvest status",
      annotations: { readOnlyHint: true, destructiveHint: false },
      description: "Inspect recent harvesting runs, per-source checkpoints, and synchronization status for all registered ingestion sources.",
      inputSchema: z.object({
        limit: z.number().int().min(1).max(20).default(5),
      }),
    },
    async ({ limit }) => {
      const runs = await env.DB.prepare(
        "SELECT id, source, source_id, started_at, completed_at, status, records_seen, records_added, records_updated, error_message FROM harvest_runs ORDER BY started_at DESC LIMIT ?",
      ).bind(limit).all();
      const state = await env.DB.prepare(
        "SELECT source, source_id, checkpoint, last_success_at, updated_at FROM harvest_state WHERE source != 'control' ORDER BY source, source_id",
      ).all();
      return {
        content: [{
          type: "text",
          text: JSON.stringify({ recent_runs: runs.results, source_state: state.results }, null, 2),
        }],
      };
    },
  );
}
