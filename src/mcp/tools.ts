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
    abstract: row.abstract,
    url: row.url,
    categories,
    source: row.source,
  };
}

export function registerTools(server: McpServer, env: Env): void {
  server.registerTool(
    "server_status",
    {
      description: "Return basic service status and configured publication sources. Does not expose credentials or infrastructure identifiers.",
      inputSchema: z.object({}),
    },
    async () => {
      let indexReady = false;
      let articleCount = 0;
      try {
        const row = await env.DB.prepare("SELECT COUNT(*) AS count FROM articles").first<{ count: number }>();
        if (row) {
          indexReady = true;
          articleCount = Number(row.count ?? 0);
        }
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
            deployment_stage: "development",
            database_binding_available: Boolean(env.DB),
            index_ready: indexReady,
            indexed_article_count: articleCount,
            sources: {
              atom: env.ATOM_FEED_URL ?? "https://www.indrastra.com/feeds/posts/default?alt=atom",
              oai_pmh: env.OAI_PMH_BASE_URL ?? "https://oai.indrastra.com/",
            },
            note: "A ready index only confirms that the article table is accessible. Feed synchronization and production deployment are tracked separately.",
          }, null, 2),
        }],
      };
    },
  );

  server.registerTool(
    "search_indrastra",
    {
      description: "Search the indexed IndraStra publication catalogue by title, abstract, content, or category. Returns source URLs and available metadata.",
      inputSchema: z.object({
        query: z.string().trim().min(2).max(200).describe("Keywords or a research question to search in IndraStra publications."),
        limit: z.number().int().min(1).max(20).default(5),
      }),
    },
    async ({ query, limit }) => {
      const term = `%${query.replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
      const { results } = await env.DB.prepare(
        `SELECT id, title, author, publication_date, abstract, url, categories_json, source
         FROM articles
         WHERE title LIKE ? ESCAPE '\\'
            OR abstract LIKE ? ESCAPE '\\'
            OR content LIKE ? ESCAPE '\\'
            OR categories_json LIKE ? ESCAPE '\\'
         ORDER BY COALESCE(publication_date, updated_date) DESC
         LIMIT ?`,
      ).bind(term, term, term, term, limit).all<ArticleRow>();

      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            query,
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
      description: "List the latest indexed IndraStra publications with canonical URLs and available metadata.",
      inputSchema: z.object({
        limit: z.number().int().min(1).max(20).default(10),
      }),
    },
    async ({ limit }) => {
      const { results } = await env.DB.prepare(
        `SELECT id, title, author, publication_date, abstract, url, categories_json, source
         FROM articles
         ORDER BY COALESCE(publication_date, updated_date) DESC
         LIMIT ?`,
      ).bind(limit).all<ArticleRow>();

      return {
        content: [{
          type: "text",
          text: JSON.stringify({ result_count: results.length, results: results.map(serializeArticle) }, null, 2),
        }],
      };
    },
  );
}
