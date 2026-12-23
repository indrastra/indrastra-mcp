import { describe, expect, it } from "vitest";
import { handleMcpOAuthRequest, oauthUnauthorized } from "./mcp-oauth";
import type { Env } from "../utils/env";

const stagingEnv = { APP_BASE_URL: "https://indrastra-mcp-staging.indrastra1.workers.dev" } as Env;
const productionEnv = { APP_BASE_URL: "https://mcp.indrastra.com" } as Env;

describe("ChatGPT MCP OAuth discovery", () => {
  it("publishes staging-specific protected resource metadata", async () => {
    const response = await handleMcpOAuthRequest(
      new Request("https://indrastra-mcp-staging.indrastra1.workers.dev/.well-known/oauth-protected-resource"),
      stagingEnv,
    );
    expect(response?.status).toBe(200);
    expect(await response?.json()).toMatchObject({
      resource: "https://indrastra-mcp-staging.indrastra1.workers.dev/mcp",
      authorization_servers: ["https://indrastra-mcp-staging.indrastra1.workers.dev"],
      scopes_supported: ["mcp:tools"],
    });
  });

  it("publishes staging-specific authorization server metadata", async () => {
    const response = await handleMcpOAuthRequest(
      new Request("https://indrastra-mcp-staging.indrastra1.workers.dev/.well-known/oauth-authorization-server"),
      stagingEnv,
    );
    expect(response?.status).toBe(200);
    expect(await response?.json()).toMatchObject({
      issuer: "https://indrastra-mcp-staging.indrastra1.workers.dev",
      authorization_endpoint: "https://indrastra-mcp-staging.indrastra1.workers.dev/authorize",
      token_endpoint: "https://indrastra-mcp-staging.indrastra1.workers.dev/token",
      token_endpoint_auth_methods_supported: ["none"],
      code_challenge_methods_supported: ["S256"],
    });
  });

  it("preserves production issuer metadata when production is configured", async () => {
    const response = await handleMcpOAuthRequest(
      new Request("https://mcp.indrastra.com/.well-known/oauth-authorization-server"),
      productionEnv,
    );
    expect(await response?.json()).toMatchObject({
      issuer: "https://mcp.indrastra.com",
      authorization_endpoint: "https://mcp.indrastra.com/authorize",
      token_endpoint: "https://mcp.indrastra.com/token",
    });
  });

  it("uses the staging issuer in the bearer challenge", () => {
    const response = oauthUnauthorized(
      new Request("https://indrastra-mcp-staging.indrastra1.workers.dev/mcp"),
      stagingEnv,
    );
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toContain(
      "https://indrastra-mcp-staging.indrastra1.workers.dev/.well-known/oauth-protected-resource",
    );
    expect(response.headers.get("WWW-Authenticate")).not.toContain("mcp.indrastra.com/");
  });

  it("rejects an unregistered client redirect URI", async () => {
    const query = new URLSearchParams({
      response_type: "code",
      client_id: "indrastra-chatgpt-mcp",
      redirect_uri: "https://attacker.example/callback",
      code_challenge: "A".repeat(43),
      code_challenge_method: "S256",
      state: "test-state",
    });
    const response = await handleMcpOAuthRequest(
      new Request("https://indrastra-mcp-staging.indrastra1.workers.dev/authorize?" + query),
      stagingEnv,
    );
    expect(response?.status).toBe(400);
    expect(await response?.json()).toMatchObject({ error: "invalid_request" });
  });
});
