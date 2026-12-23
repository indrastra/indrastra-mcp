import type { Env } from "../utils/env";
import { getPortalAccount } from "./auth";
import { randomToken, sha256 } from "./security";

export const CHATGPT_OAUTH_CLIENT_ID = "indrastra-chatgpt-mcp";
const CHATGPT_CALLBACK = "https://chatgpt.com/connector/oauth/m-QqPRT2q7iu";
const CODE_TTL_MS = 5 * 60 * 1000;
const ACCESS_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30;

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", Pragma: "no-cache" } });
}

function formError(error: string, description: string, status = 400): Response {
  return json({ error, error_description: description }, status);
}

async function readForm(request: Request): Promise<URLSearchParams | null> {
  const type = request.headers.get("Content-Type") ?? "";
  if (!type.toLowerCase().includes("application/x-www-form-urlencoded")) return null;
  const length = Number(request.headers.get("Content-Length") ?? "0");
  if (length > 8192) return null;
  try {
    const raw = await request.text();
    if (raw.length > 8192) return null;
    return new URLSearchParams(raw);
  } catch {
    return null;
  }
}

function issuerUrl(request: Request, env: Env): string {
  return (env.APP_BASE_URL ?? new URL(request.url).origin).replace(/\\/$/, "");
}

function validRedirect(uri: string): boolean {
  return uri === CHATGPT_CALLBACK;
}

function loginRedirect(authorizeUrl: URL, issuer: string): Response {
  const login = new URL("/login", issuer);
  login.searchParams.set("continue", authorizeUrl.toString());
  return Response.redirect(login.toString(), 302);
}

export async function handleMcpOAuthRequest(request: Request, env: Env): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  const issuer = issuerUrl(request, env);
  const resource = `${issuer}/mcp`;

  if (path === "/.well-known/oauth-protected-resource") {
    if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
    return json({
      resource,
      authorization_servers: [issuer],
      bearer_methods_supported: ["header"],
      scopes_supported: ["mcp:tools"],
    });
  }

  if (path === "/.well-known/oauth-authorization-server") {
    if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
    return json({
      issuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code"],
      token_endpoint_auth_methods_supported: ["none"],
      code_challenge_methods_supported: ["S256"],
      scopes_supported: ["mcp:tools"],
      authorization_response_iss_parameter_supported: true,
    });
  }

  if (path === "/authorize") {
    if (request.method !== "GET") return new Response("Method not allowed", { status: 405, headers: { Allow: "GET" } });
    const clientId = url.searchParams.get("client_id") ?? "";
    const redirectUri = url.searchParams.get("redirect_uri") ?? "";
    const responseType = url.searchParams.get("response_type");
    const challenge = url.searchParams.get("code_challenge") ?? "";
    const challengeMethod = url.searchParams.get("code_challenge_method");
    const state = url.searchParams.get("state") ?? "";
    const requestedResource = url.searchParams.get("resource") ?? resource;
    if (clientId !== CHATGPT_OAUTH_CLIENT_ID || !validRedirect(redirectUri)) return formError("invalid_request", "Unrecognized client or redirect URI.");
    if (responseType !== "code" || challengeMethod !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(challenge) || !state || state.length > 512) {
      return formError("invalid_request", "Authorization Code with PKCE S256 and state is required.");
    }
    if (requestedResource !== resource) return formError("invalid_target", "The requested resource is not supported.");

    const account = await getPortalAccount(request, env);
    if (!account) return loginRedirect(url, issuer);

    const rawCode = randomToken(32);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + CODE_TTL_MS).toISOString();
    await env.DB.prepare(
      `INSERT INTO oauth_authorization_codes
       (code_hash, client_id, redirect_uri, account_id, code_challenge, resource, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      await sha256(rawCode), clientId, redirectUri, account.id, challenge, requestedResource, now.toISOString(), expiresAt,
    ).run();

    const callback = new URL(redirectUri);
    callback.searchParams.set("code", rawCode);
    callback.searchParams.set("state", state);
    callback.searchParams.set("iss", ISSUER);
    return Response.redirect(callback.toString(), 302);
  }

  if (path === "/token") {
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
    const form = await readForm(request);
    if (!form) return formError("invalid_request", "Expected an application/x-www-form-urlencoded request.");
    if (form.get("grant_type") !== "authorization_code") return formError("unsupported_grant_type", "Only authorization_code is supported.");
    const clientId = form.get("client_id") ?? "";
    const redirectUri = form.get("redirect_uri") ?? "";
    const rawCode = form.get("code") ?? "";
    const verifier = form.get("code_verifier") ?? "";
    if (clientId !== CHATGPT_OAUTH_CLIENT_ID || !validRedirect(redirectUri)) return formError("invalid_client", "Client or redirect URI is invalid.", 401);
    if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || !rawCode || rawCode.length > 160) {
      return formError("invalid_grant", "Authorization code or PKCE verifier is invalid.");
    }

    const code = await env.DB.prepare(
      "SELECT code_hash, client_id, redirect_uri, account_id, code_challenge, resource, expires_at FROM oauth_authorization_codes WHERE code_hash = ? LIMIT 1",
    ).bind(await sha256(rawCode)).first<{
      code_hash: string; client_id: string; redirect_uri: string; account_id: string;
      code_challenge: string; resource: string; expires_at: string;
    }>();
    if (!code || code.expires_at <= new Date().toISOString() || code.client_id !== clientId ||
        code.redirect_uri !== redirectUri || code.resource !== resource) {
      return formError("invalid_grant", "Authorization code is expired, invalid, or already used.");
    }
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    const challenge = btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
    if (challenge !== code.code_challenge) return formError("invalid_grant", "PKCE verification failed.");

    const rawToken = `is_live_${randomToken(32)}`;
    const tokenId = crypto.randomUUID();
    const now = new Date();
    const createdAt = now.toISOString();
    const expiresAt = new Date(now.getTime() + ACCESS_TOKEN_TTL_SECONDS * 1000).toISOString();
    const deleted = await env.DB.prepare(
      "DELETE FROM oauth_authorization_codes WHERE code_hash = ? AND expires_at > ?",
    ).bind(code.code_hash, createdAt).run();
    if ((deleted.meta?.changes ?? 0) !== 1) return formError("invalid_grant", "Authorization code has already been used.");
    try {
      const issued = await env.DB.prepare(
        `INSERT INTO api_tokens (id, account_id, name, token_prefix, token_hash, status, created_at, expires_at)
         SELECT ?, ?, 'ChatGPT MCP connector', ?, ?, 'active', ?, ?
         WHERE (SELECT COUNT(*) FROM api_tokens WHERE account_id = ? AND status = 'active' AND expires_at > ?) < 5`,
      ).bind(tokenId, code.account_id, rawToken.slice(0, 16), await sha256(rawToken), createdAt, expiresAt, code.account_id, createdAt).run();
      if ((issued.meta?.changes ?? 0) !== 1) return formError("access_denied", "This account has reached its five active-token limit.", 403);
      await env.DB.prepare(
        "INSERT INTO account_events (account_id, event_type, metadata_json, created_at) VALUES (?, 'chatgpt_oauth_token_issued', ?, ?)",
      ).bind(code.account_id, JSON.stringify({ token_id: tokenId, expires_at: expiresAt }), createdAt).run();
    } catch {
      return formError("server_error", "Unable to issue an access token.", 500);
    }
    return json({
      access_token: rawToken,
      token_type: "Bearer",
      expires_in: ACCESS_TOKEN_TTL_SECONDS,
      scope: "mcp:tools",
    });
  }

  return null;
}

export function oauthUnauthorized(request: Request, env: Env): Response {
  const issuer = issuerUrl(request, env);
  return Response.json(
    { error: "Unauthorized" },
    {
      status: 401,
      headers: {
        "WWW-Authenticate": 'Bearer realm="IndraStra MCP", resource_metadata="${issuer}/.well-known/oauth-protected-resource", scope="mcp:tools"',
        "Cache-Control": "no-store",
      },
    },
  );
}
