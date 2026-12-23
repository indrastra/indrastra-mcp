import { describe, expect, it } from "vitest";
import { handleMcpOAuthRequest, oauthUnauthorized } from "./mcp-oauth";
import type { Env } from "../utils/env";

const env = {} as Env;

describe("ChatGPT MCP OAuth discovery", () => {
  it("publishes protected resource metadata for the canonical MCP endpoint", async () => {
    const response = await handleMcpOAuthRequest(
      new Request("https://mcp.indrastra.com/.well-known/oauth-protected-resource"),
      env,
    );
    expect(response?.status).toBe(200);
    expect(await response?.json()).toMatchObject({
      resource: "https://mcp.indrastra.com/mcp",
      authorization_servers: ["https://mcp.indrastra.com"],
      scopes_supported: ["mcp:tools"],
    });
  });

  it("publishes authorization code, public-client and PKCE metadata", async () => {
    const response = await handleMcpOAuthRequest(
      new Request("https://mcp.indrastra.com/.well-known/oauth-authorization-server"),
      env,
    );
    expect(response?.status).toBe(200);
    expect(await response?.json()).toMatchObject({
      issuer: "https://mcp.indrastra.com",
      authorization_endpoint: "https://mcp.indrastra.com/authorize",
      token_endpoint: "https://mcp.indrastra.com/token",
      token_endpoint_auth_methods_supported: ["none"],
      code_challenge_methods_supported: ["S256"],
    });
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
      new Request("https://mcp.indrastra.com/authorize?" + query),
      env,
    );
    expect(response?.status).toBe(400);
    expect(await response?.json()).toMatchObject({ error: "invalid_request" });
  });

  it("advertises protected resource discovery in the bearer challenge", () => {
    const response = oauthUnauthorized();
    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toContain(
      "https://mcp.indrastra.com/.well-known/oauth-protected-resource",
    );
  });
});
