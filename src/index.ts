import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import type { Env } from "./utils/env";
import { registerTools } from "./mcp/tools";
import { getHarvestControlState, harvestRegisteredSources } from "./ingestion/dispatch";
import { buildLandingPage, type LandingSource } from "./landing";
import { authenticateApiToken, recordApiTokenUsage } from "./portal/auth";
import { handleMcpOAuthRequest, oauthUnauthorized } from "./portal/mcp-oauth";
import { cleanupPortalData, handlePortalRequest } from "./portal/routes";
import { quotaAlertEmail, sendPortalEmail } from "./portal/email";
import { buildStatusPage, type StatusRun, type StatusSource } from "./status";
import { buildPrivacyPage } from "./privacy";
import { buildTrustPage } from "./trust";
import { BRAND_LOGO_BASE64 } from "./brand-logo";

function createServer(env: Env): McpServer {
  const server = new McpServer({
    name: env.MCP_SERVER_NAME ?? "IndraStra MCP",
    version: env.MCP_SERVER_VERSION ?? "0.1.0",
  });

  registerTools(server, env);
  return server;
}

async function notifyQuotaThreshold(
  env: Env,
  accountId: string,
  used: number,
  quota: number,
  exhausted: boolean,
): Promise<void> {
  try {
    const account = await env.DB.prepare(
      "SELECT email, full_name FROM accounts WHERE id = ? AND status = 'active' LIMIT 1",
    ).bind(accountId).first<{ email: string; full_name: string }>();
    if (!account) return;
    const base = env.APP_BASE_URL ?? "https://mcp.indrastra.com";
    const message = quotaAlertEmail(base, account.full_name, used, quota);
    await sendPortalEmail(
      env,
      account.email,
      exhausted ? "IndraStra MCP daily quota reached" : "IndraStra MCP daily quota 80% used",
      message.html,
      message.text,
    );
    await env.DB.prepare(
      "INSERT INTO account_events (account_id, event_type, metadata_json, created_at) VALUES (?, ?, ?, ?)",
    ).bind(
      accountId,
      exhausted ? "daily_quota_exhausted_notification_sent" : "daily_quota_80_percent_notification_sent",
      JSON.stringify({ used, quota }),
      new Date().toISOString(),
    ).run();
  } catch (error) {
    console.error(JSON.stringify({
      event: "daily_quota_notification_failed",
      error_type: error instanceof Error ? error.name : "unknown",
    }));
  }
}

function unauthorized(): Response {
  return Response.json({ error: "Unauthorized" }, { status: 401 });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    const oauthResponse = await handleMcpOAuthRequest(request, env);
    if (oauthResponse) return oauthResponse;

    if (url.pathname === "/brand/logo.png" && request.method === "GET") {
      const binary = Uint8Array.from(atob(BRAND_LOGO_BASE64), (character) => character.charCodeAt(0));
      return new Response(binary, {
        headers: {
          "Content-Type": "image/png",
          "Cache-Control": "public, max-age=86400, immutable",
          "X-Content-Type-Options": "nosniff",
          "Cross-Origin-Resource-Policy": "same-origin",
        },
      });
    }

    const portalResponse = await handlePortalRequest(request, env);
    if (portalResponse) return portalResponse;

    if (url.pathname === "/trust" && request.method === "GET") {
      return new Response(buildTrustPage(), {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=300",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "strict-origin-when-cross-origin",
          "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'",
        },
      });
    }

    if (url.pathname === "/privacy" && request.method === "GET") {
      return new Response(buildPrivacyPage(), {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=300",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "strict-origin-when-cross-origin",
          "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'",
        },
      });
    }

    if (url.pathname === "/health" && request.method === "GET") {
      return Response.json({
        service: env.MCP_SERVER_NAME ?? "IndraStra MCP",
        status: "available",
        mcp_endpoint: "/mcp",
        stage: env.DEPLOYMENT_STAGE ?? "development",
      });
    }

    if (url.pathname === "/service-status" && request.method === "GET") {
      const [articles, searchIndex, sources, runs, latestRuns] = await Promise.all([
        env.DB.prepare("SELECT COUNT(*) AS count FROM articles").first<{ count: number }>(),
        env.DB.prepare("SELECT COUNT(*) AS count FROM articles_fts_docsize").first<{ count: number }>(),
        env.DB.prepare(
          `SELECT s.source_id, s.name, s.source_type, s.content_type, s.enabled,
                  s.harvest_interval_hours, h.last_success_at
           FROM sources s LEFT JOIN harvest_state h ON h.source_id = s.source_id
           ORDER BY s.priority, s.source_id`,
        ).all<StatusSource>(),
        env.DB.prepare(
          `SELECT source_id, status, started_at, completed_at,
                  records_seen, records_added, records_updated
           FROM harvest_runs ORDER BY id DESC LIMIT 10`,
        ).all<StatusRun>(),
        env.DB.prepare(
          `SELECT h.source_id, h.status, h.started_at, h.completed_at,
                  h.records_seen, h.records_added, h.records_updated
           FROM harvest_runs h
           WHERE h.id = (SELECT MAX(latest.id) FROM harvest_runs latest WHERE latest.source_id = h.source_id)`,
        ).all<StatusRun>(),
      ]);
      return new Response(buildStatusPage(
        env.DEPLOYMENT_STAGE ?? "development",
        articles?.count ?? 0,
        searchIndex?.count ?? 0,
        sources.results,
        runs.results,
        latestRuns.results,
      ), {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=60",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "no-referrer",
          "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'",
        },
      });
    }

    if (url.pathname === "/" && request.method === "GET") {
      let sources: LandingSource[] = [];
      try {
        const result = await env.DB.prepare(
          `SELECT s.source_id, s.name, s.source_type, s.enabled, s.harvest_interval_hours,
                  s.content_type, h.last_success_at
           FROM sources s LEFT JOIN harvest_state h ON h.source_id = s.source_id
           ORDER BY s.priority, s.source_id`,
        ).all<LandingSource>();
        sources = result.results;
      } catch (error) {
        console.error(JSON.stringify({ event: "landing_source_registry_unavailable", error: String(error) }));
      }
      return new Response(buildLandingPage(env.DEPLOYMENT_STAGE ?? "development", sources, Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET)), {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "public, max-age=300",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "strict-origin-when-cross-origin",
          "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'",
        },
      });
    }

    // Manual harvest trigger is deliberately restricted to staging.
    if (url.pathname === "/admin/harvest") {
      if (env.DEPLOYMENT_STAGE !== "staging") {
        return Response.json({ error: "Manual harvest is disabled outside staging." }, { status: 404 });
      }
      if (request.method !== "POST") {
        return Response.json({ error: "Method not allowed. Use POST." }, { status: 405, headers: { Allow: "POST" } });
      }
      if (!env.HARVEST_TRIGGER_TOKEN) {
        return Response.json({ error: "Staging harvest trigger is not configured." }, { status: 503 });
      }
      const authorization = request.headers.get("Authorization");
      if (authorization !== `Bearer ${env.HARVEST_TRIGGER_TOKEN}`) return unauthorized();

      const harvestControl = await getHarvestControlState(env);
      if (harvestControl.paused) {
        return Response.json({ error: "Harvest intake is paused for maintenance." }, { status: 503 });
      }
      if (harvestControl.locked) {
        return Response.json({ error: "A harvest is already running." }, { status: 409 });
      }

      const cutoff = new Date(Date.now() - 30 * 60 * 1000).toISOString();
      const active = await env.DB.prepare(
        "SELECT source, started_at FROM harvest_runs WHERE status = 'running' AND started_at >= ? LIMIT 1",
      ).bind(cutoff).first<{ source: string; started_at: string }>();
      if (active) {
        return Response.json(
          { error: "A harvest is already running.", active_run: active },
          { status: 409 },
        );
      }

      const startedAt = new Date().toISOString();
      ctx.waitUntil((async () => {
        const results = await harvestRegisteredSources(env);
        console.log(JSON.stringify({
          event: "manual_staging_harvest_completed",
          startedAt,
          completedAt: new Date().toISOString(),
          results,
        }));
      })());
      return Response.json({
        stage: "staging",
        status: "started",
        started_at: startedAt,
        message: "Harvest has been queued. Use the MCP get_harvest_status tool to monitor progress.",
      }, { status: 202 });
    }

    if (url.pathname === "/mcp" && request.method === "OPTIONS") {
      const transport = createMcpHandler(() => createServer(env), {
        route: "/mcp",
        legacy: "stateless",
      });
      return transport(request, env, ctx);
    }

    if (url.pathname === "/mcp") {
      const hasAuthorization = request.headers.has("Authorization");
      const apiToken = hasAuthorization ? await authenticateApiToken(request, env) : null;
      if (hasAuthorization && !apiToken) return oauthUnauthorized(request, env);
      if (env.MCP_AUTH_REQUIRED === "true" && !apiToken) return oauthUnauthorized(request, env);

      if (apiToken) {
        const limiter = apiToken.tier === "institutional"
          ? env.MCP_INSTITUTIONAL_RATE_LIMITER
          : apiToken.tier === "partner"
            ? env.MCP_PARTNER_RATE_LIMITER
            : env.MCP_COMMUNITY_RATE_LIMITER;
        if (!limiter) {
          return Response.json({ error: "Rate limiting is not configured." }, { status: 503 });
        }
        const rate = await limiter.limit({ key: apiToken.id });
        if (!rate.success) {
          return Response.json(
            { error: "API token rate limit exceeded. Retry after the current window." },
            { status: 429, headers: { "Retry-After": "60" } },
          );
        }
        const configuredQuota = apiToken.tier === "institutional"
          ? env.INSTITUTIONAL_DAILY_QUOTA
          : apiToken.tier === "partner"
            ? env.PARTNER_DAILY_QUOTA
            : env.COMMUNITY_DAILY_QUOTA;
        const defaults = { community: 10_000, institutional: 100_000, partner: 500_000 };
        const dailyQuota = Math.max(1, Math.floor(Number(configuredQuota) || defaults[apiToken.tier]));
        let usedRequestsToday: number | null;
        try {
          usedRequestsToday = await recordApiTokenUsage(env, apiToken.id, apiToken.account_id, dailyQuota);
        } catch (error) {
          console.error(JSON.stringify({ event: "api_token_usage_record_failed", error: String(error) }));
          return Response.json({ error: "API usage accounting is temporarily unavailable." }, { status: 503 });
        }
        if (usedRequestsToday === null) {
          const now = new Date();
          const nextUtcDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
          const retryAfter = Math.max(1, Math.ceil((nextUtcDay - now.getTime()) / 1000));
          return Response.json(
            { error: "API token daily request quota exceeded. Quota resets at 00:00 UTC." },
            { status: 429, headers: { "Retry-After": String(retryAfter) } },
          );
        }
        const alertThreshold = Math.ceil(dailyQuota * 0.8);
        if (usedRequestsToday === dailyQuota) {
          ctx.waitUntil(notifyQuotaThreshold(env, apiToken.account_id, usedRequestsToday, dailyQuota, true));
        } else if (usedRequestsToday === alertThreshold) {
          ctx.waitUntil(notifyQuotaThreshold(env, apiToken.account_id, usedRequestsToday, dailyQuota, false));
        }
      }
    }

    const handler = createMcpHandler(() => createServer(env), {
      route: "/mcp",
      legacy: "stateless",
    });

    const startedAt = Date.now();
    try {
      const response = await handler(request, env, ctx);
      console.log(JSON.stringify({
        event: "mcp_http_request_completed",
        method: request.method,
        path: url.pathname,
        status: response.status,
        duration_ms: Date.now() - startedAt,
        protocol_version: request.headers.get("MCP-Protocol-Version"),
      }));
      return response;
    } catch (error) {
      console.error(JSON.stringify({
        event: "mcp_http_request_failed",
        method: request.method,
        path: url.pathname,
        duration_ms: Date.now() - startedAt,
        error: String(error),
      }));
      throw error;
    }
  },

  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil((async () => {
      const startedAt = new Date().toISOString();
      console.log(JSON.stringify({ event: "scheduled_harvest_started", scheduledTime: controller.scheduledTime, cron: controller.cron }));

      const harvestControl = await getHarvestControlState(env);
      if (harvestControl.paused || harvestControl.locked) {
        console.log(JSON.stringify({
          event: "scheduled_harvest_skipped",
          reason: harvestControl.paused ? "maintenance_pause" : "harvest_lease_active",
        }));
        return;
      }

      try {
        await cleanupPortalData(env);
        console.log(JSON.stringify({ event: "portal_data_cleanup_completed", completedAt: new Date().toISOString() }));
      } catch (error) {
        console.error(JSON.stringify({ event: "portal_data_cleanup_failed", error: String(error) }));
      }

      const results = await harvestRegisteredSources(env);

      console.log(JSON.stringify({ event: "scheduled_harvest_completed", startedAt, completedAt: new Date().toISOString(), results }));
    })());
  },
} satisfies ExportedHandler<Env>;
