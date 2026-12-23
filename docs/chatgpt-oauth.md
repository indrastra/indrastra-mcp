# ChatGPT OAuth connection

**Status:** Implemented on `feature/chatgpt-oauth-mcp`; not yet deployed to production.

## ChatGPT custom connector settings

| Field | Value |
|---|---|
| Authentication | OAuth |
| Registration method | User-Defined OAuth Client |
| Callback URL | `https://chatgpt.com/connector/oauth/m-QqPRT2q7iu` |
| OAuth client ID | `indrastra-chatgpt-mcp` |
| OAuth client secret | Leave blank |
| Token endpoint auth method | `none` |

The client is a public OAuth client. The authorization-code flow requires PKCE using S256. Do not create or enter a Google OAuth client ID here; Google OIDC is the upstream account sign-in mechanism used by the IndraStra portal.

## Endpoints

- Protected resource metadata: `/.well-known/oauth-protected-resource`
- Authorization server metadata: `/.well-known/oauth-authorization-server`
- Authorization: `/authorize`
- Token exchange: `/token`
- MCP resource: `/mcp`

The OAuth resource is exactly `https://mcp.indrastra.com/mcp`. The server validates the registered client ID, exact ChatGPT callback URI, resource, state, and PKCE verifier. Authorization codes are single-use and expire after five minutes.

## Account and token controls

The authorization endpoint reuses the existing IndraStra Google OIDC portal session. If no session exists, the user is sent to the portal sign-in page; after successful Google sign-in, the browser resumes the original authorization request.

Issued access tokens are stored as hashes in the existing API-token table. This preserves account-tier rate limits, account-wide daily quotas, expiry checks, dashboard revocation, and the existing five-active-token limit. The current access-token lifetime is 30 days. There is no refresh-token grant in this implementation; a user must reconnect after expiry.

## Deployment requirements

1. Apply migrations `0011_oauth_authorization_codes.sql` and `0012_google_oauth_continuation.sql` to the production D1 database.
2. Deploy the Worker release containing this feature.
3. Verify both discovery documents, Google sign-in continuation, authorization-code exchange, PKCE rejection, token revocation, and authenticated MCP tool calls.
4. Only after deployment and verification, enter the settings above in ChatGPT and complete the connection.

Production deployment is a separate release action and must not be performed as part of feature-branch development.
