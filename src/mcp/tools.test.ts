import { beforeEach, describe, expect, it, vi } from "vitest";
import type { McpServer } from "@modelcontextprotocol/server";
import { registerTools } from "./tools";
import type { Env } from "../utils/env";

type RegisteredTool = {
  schema: { safeParse: (value: unknown) => { success: boolean } };
  handler: (args: Record<string, unknown>) => Promise<{ content: Array<{ type: string; text: string }> }>;
};

const registered = new Map<string, RegisteredTool>();
const prepare = vi.fn();

function makeEnv(): Env {
  const db = { prepare } as unknown as D1Database;
  return { DB: db, DEPLOYMENT_STAGE: "test" };
}

function invoke(name: string, args: Record<string, unknown> = {}) {
  const tool = registered.get(name);
  if (!tool) throw new Error(`Tool not registered: ${name}`);
  return tool.handler(args);
}

function payload(result: { content: Array<{ type: string; text: string }> }) {
  expect(result.content[0]?.type).toBe("text");
  return JSON.parse(result.content[0]!.text) as Record<string, unknown>;
}

describe("MCP tool registration and handlers", () => {
  beforeEach(() => {
    registered.clear();
    prepare.mockReset();
    const server = {
      registerTool: (name: string, config: { inputSchema: { safeParse: (value: unknown) => { success: boolean } } }, handler: RegisteredTool["handler"]) => {
        registered.set(name, { schema: config.inputSchema, handler });
      },
    } as unknown as McpServer;
    registerTools(server, makeEnv());
  });

  it("registers the complete read-only tool surface", () => {
    expect([...registered.keys()].sort()).toEqual([
      "get_article",
      "get_harvest_status",
      "get_latest_articles",
      "search_indrastra",
      "server_status",
    ]);
  });

  it("validates search inputs and optional source filters", () => {
    const schema = registered.get("search_indrastra")!.schema;
    expect(schema.safeParse({ query: "AI policy" }).success).toBe(true);
    expect(schema.safeParse({ query: "x" }).success).toBe(false);
    expect(schema.safeParse({ query: "AI policy", limit: 21 }).success).toBe(false);
    expect(schema.safeParse({ query: "AI policy", source_id: "wiki-indrastra", content_type: "wiki-page" }).success).toBe(true);
  });

  it("returns a stable empty result for punctuation-only searches without querying D1", async () => {
    const result = payload(await invoke("search_indrastra", { query: "!!!", limit: 5 }));
    expect(result).toMatchObject({ result_count: 0, results: [] });
    expect(prepare).not.toHaveBeenCalled();
  });

  it("binds search terms and source/content filters rather than interpolating user input", async () => {
    const all = vi.fn().mockResolvedValue({ results: [] });
    const bind = vi.fn().mockReturnValue({ all });
    prepare.mockReturnValue({ bind });
    const result = payload(await invoke("search_indrastra", {
      query: 'AI "policy"',
      limit: 7,
      source_id: "wiki-indrastra",
      content_type: "wiki-page",
    }));
    expect(result).toMatchObject({ result_count: 0, results: [], source_id: "wiki-indrastra", content_type: "wiki-page" });
    expect(prepare).toHaveBeenCalledOnce();
    expect(prepare.mock.calls[0]![0]).toContain("a.source_id = ?");
    expect(prepare.mock.calls[0]![0]).toContain("a.content_type = ?");
    expect(bind).toHaveBeenCalledWith('"AI" OR "policy"', "wiki-indrastra", "wiki-page", 7);
  });

  it("requires exactly one article locator", () => {
    const schema = registered.get("get_article")!.schema;
    expect(schema.safeParse({ url: "https://www.indrastra.com/example" }).success).toBe(true);
    expect(schema.safeParse({ record_id: "abc" }).success).toBe(true);
    expect(schema.safeParse({}).success).toBe(false);
    expect(schema.safeParse({ url: "https://www.indrastra.com/example", record_id: "abc" }).success).toBe(false);
  });


  it("returns complete article content without an arbitrary 30,000-character truncation", async () => {
    const fullContent = "<article>" + "x".repeat(40000) + "</article>";
    const first = vi.fn().mockResolvedValue({ id: "record-1", content: fullContent });
    prepare.mockReturnValue({ bind: vi.fn().mockReturnValue({ first }) });
    const result = payload(await invoke("get_article", { record_id: "record-1" }));
    const article = result.article as Record<string, unknown>;
    expect(article.content).toBe(fullContent);
    expect(article.content_truncated).toBeUndefined();
  });

  it("reports degraded status when the database schema is unavailable without leaking errors", async () => {
    prepare.mockImplementation(() => { throw new Error("sensitive database detail"); });
    const result = payload(await invoke("server_status"));
    expect(result).toMatchObject({
      status: "degraded",
      deployment_stage: "test",
      database_binding_available: true,
      index_ready: false,
      indexed_article_count: 0,
    });
    expect(JSON.stringify(result)).not.toContain("sensitive database detail");
  });
});
