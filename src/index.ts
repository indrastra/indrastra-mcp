import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import type { Env } from "./utils/env";
import { registerTools } from "./mcp/tools";
import { harvestAtom, harvestOaiPmh } from "./ingestion/sync";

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
        status: "available",
        mcp_endpoint: "/mcp",
        stage: env.DEPLOYMENT_STAGE ?? "development",
        note: "Feed ingestion and deployment verification is pending for this stage.",
      });
    }

    const handler = createMcpHandler(() => createServer(env), {
      route: "/mcp",
      legacy: "stateless",
    });

    return handler(request, env, ctx);
  },

  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil((async () => {
      const startedAt = new Date().toISOString();
      console.log(JSON.stringify({ event: "scheduled_harvest_started", scheduledTime: controller.scheduledTime, cron: controller.cron }));

      const results: Record<string, unknown> = {};
      try {
        results.atom = await harvestAtom(env);
      } catch (error) {
        results.atom = { status: "failed", error: String(error) };
        console.error(JSON.stringify({ event: "atom_harvest_failed", error: String(error) }));
      }

      try {
        results.oai_pmh = await harvestOaiPmh(env);
      } catch (error) {
        results.oai_pmh = { status: "failed", error: String(error) };
        console.error(JSON.stringify({ event: "oai_pmh_harvest_failed", error: String(error) }));
      }

      console.log(JSON.stringify({ event: "scheduled_harvest_completed", startedAt, completedAt: new Date().toISOString(), results }));
    })());
  },
} satisfies ExportedHandler<Env>;
