import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import type { Env } from "./utils/env";
import { registerTools } from "./mcp/tools";

function createServer(env: Env): McpServer {
  const server = new McpServer({
    name: env.MCP_SERVER_NAME ?? "IndraStra MCP",
    version: env.MCP_SERVER_VERSION ?? "0.1.0",
  });

  registerTools(server, env);
  return server;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/" && request.method === "GET") {
      return Response.json({
        service: env.MCP_SERVER_NAME ?? "IndraStra MCP",
        status: "operational",
        mcp_endpoint: "/mcp",
      });
    }

    const handler = createMcpHandler(() => createServer(env), {
      route: "/mcp",
      legacy: "stateless",
    });

    return handler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
