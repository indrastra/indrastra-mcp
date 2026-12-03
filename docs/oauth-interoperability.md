# IndraStra MCP OAuth 2.1 and client interoperability architecture

**Status:** Design proposal — documentation only; no OAuth authorization-server implementation is included in this change.

**Target branch:** `docs/mcp-oauth-interoperability-architecture`

**Scope:** Add standards-based authorization for remote HTTP MCP clients while preserving the existing IndraStra MCP server, ingestion pipeline, portal, API-token integrations, account tiers and quotas.

## 1. Executive summary

IndraStra MCP should support a broad range of standards-compliant MCP clients rather than implement a ChatGPT-specific connector.

The proposed design adds an OAuth 2.1 authorization layer around the existing remote MCP endpoint. It follows the MCP authorization specification and the relevant OAuth discovery and protected-resource standards. The same authorization service should serve ChatGPT, Claude, MCP Inspector, IDE integrations and other clients, subject to each client's supported transport and OAuth capabilities.

This is an additive capability. It must not require a rewrite of MCP tools, ingestion adapters, source registry, article storage or the existing account portal.

## 2. Design principles and non-goals

### Principles

1. **Standards first:** follow the current MCP authorization specification, OAuth 2.1 security model, PKCE, OAuth Authorization Server Metadata, OAuth Protected Resource Metadata and supported client-registration mechanisms.
2. **One authorization service:** do not create separate ChatGPT, Claude or IDE authentication implementations.
3. **Preserve existing integrations:** existing IndraStra API bearer tokens remain supported during and after the OAuth rollout.
4. **Reuse identities, not credentials:** OAuth grants are linked to existing IndraStra accounts. Google sign-in remains an upstream identity/login option for the portal; Google OAuth client credentials are not MCP client credentials.
5. **Least privilege:** issue tokens for the exact MCP resource and requested read-only scopes.
6. **Additive data changes:** use new D1 tables and migrations. Do not replace or destructively alter existing account, token, usage, article or harvest tables.
7. **Environment isolation:** staging and production authorization issuers, resource identifiers, secrets, databases and redirect configuration remain separate.
8. **No anonymous production access:** production continues to require valid authentication.
9. **Observable and reversible:** add audit events, automated conformance tests and staged rollout controls before production enablement.

### Non-goals

- Replacing Google sign-in or the existing registration portal.
- Rewriting the five existing MCP tools.
- Replacing API tokens or forcing existing API consumers to migrate immediately.
- Changing article ingestion, OAI-PMH, Atom, MediaWiki, source registry, FTS5 indexing or harvest schedules.
- Changing account tiers, quota values or pricing policy as part of the OAuth project.
- Providing write/publish/edit capabilities to source platforms.
- Guaranteeing compatibility with clients that do not support remote HTTP MCP or the required OAuth mechanisms.

## 3. Existing system to preserve

The current application includes:

- Cloudflare Worker remote MCP endpoint at `/mcp`.
- Cloudflare D1 article catalogue, FTS5 search index, source registry and harvest history.
- Existing tools: `server_status`, `search_indrastra`, `get_article`, `get_latest_articles` and `get_harvest_status`.
- Registration, email verification, sign-in, browser sessions, dashboard, API-token management and account export.
- Google OAuth sign-in integration in the portal.
- API bearer-token validation, per-token rate limiting and account-wide daily quotas.
- Separate staging and production environments.

These remain the foundation. OAuth is introduced at the HTTP authentication boundary, before existing MCP request handling. Tool registration and tool input/output contracts should remain unchanged.

## 4. Target architecture

```text
ChatGPT / Claude / MCP Inspector / IDE clients / other MCP clients
                              |
                              | MCP over Streamable HTTP
                              v
                    IndraStra MCP resource server
                    https://mcp.indrastra.com/mcp
                              |
                  Bearer-token validation
                              |
                  +-----------+-----------+
                  |                       |
             OAuth access token      Existing API token
                  |                       |
                  +-----------+-----------+
                              |
                  Existing account / tier / quota
                              |
                       Existing MCP tools
                              |
                 Existing D1 catalogue and index

OAuth authorization endpoints (same service boundary, logically separate):
  /authorize
  /token
  /register (if Dynamic Client Registration is enabled)
  /revoke
  /.well-known/oauth-authorization-server
  /.well-known/oauth-protected-resource
```

The authorization server may initially run in the same Cloudflare Worker deployment as the MCP resource server, but it must remain a distinct module with clearly separated route handling, validation and storage. A separate Worker can be considered later if operational or security boundaries justify it; it is not required for the first release.

## 5. Standards and discovery requirements

Implement against the MCP authorization specification version adopted by the project at implementation time. The current design baseline is the MCP authorization specification dated 2025-11-25.

The implementation must support:

- OAuth 2.1 authorization-code flow.
- PKCE using S256; do not permit plain PKCE.
- OAuth 2.0 Protected Resource Metadata (RFC 9728).
- OAuth 2.0 Authorization Server Metadata (RFC 8414) or OpenID Connect Discovery 1.0.
- Bearer-token transport and validation consistent with the MCP authorization specification.
- Exact resource/audience binding so a token issued for another API cannot be replayed at IndraStra MCP.
- Secure client registration using supported pre-registration, Client ID Metadata Documents (CIMD), and/or Dynamic Client Registration (DCR).

Discovery must be tested using both mechanisms required by the MCP specification:
1. A `401 Unauthorized` response with a `WWW-Authenticate` challenge containing the correct `resource_metadata` URL and required scope guidance.
2. The applicable well-known protected-resource metadata endpoint(s).

The protected-resource metadata must advertise the correct authorization-server issuer. The authorization-server metadata must accurately describe the issuer, authorization endpoint, token endpoint, supported response types, grant types, PKCE methods, scopes and registration capabilities.

Do not advertise a feature until it is implemented and tested. In particular, do not advertise DCR or CIMD support merely because a client-registration route exists.

## 6. Client registration policy

Support multiple registration approaches to maximize interoperability without accepting arbitrary or unsafe clients.

Preferred strategy:

1. Support Client ID Metadata Documents when practical and when the MCP client uses them.
2. Support Dynamic Client Registration as a compatibility mechanism, with strict validation and abuse controls.
3. Support pre-registered clients as a controlled fallback for clients that cannot use the other methods.

Registration controls:

- Validate client metadata and redirect URI syntax.
- Require HTTPS redirect URIs except explicitly permitted loopback development cases.
- Use exact redirect URI matching; no wildcard, substring or open redirect matching.
- Reject unsafe schemes and malformed URLs.
- Do not fetch arbitrary metadata URLs without SSRF protections. Apply URL scheme, DNS/IP and redirect restrictions, response-size limits, timeouts and safe content-type validation.
- Store client identifiers, metadata, registration time, status and applicable policy. Do not store client secrets in plaintext.
- Public clients must use PKCE and must not be treated as confidential clients.
- Apply rate limits and abuse monitoring to registration.
- Provide a revocation/disable mechanism for abusive or compromised clients.

The precise CIMD/DCR implementation and client policy should be confirmed during the standards and threat-model review before coding.

## 7. Authorization and account experience

An MCP client initiates authorization and redirects the user to the IndraStra authorization interface.

1. The user signs in to an existing IndraStra account.
2. Existing portal identity mechanisms may be used, including Google sign-in where configured.
3. IndraStra displays the requesting client identity, requested scopes and resource.
4. The user explicitly approves or denies the grant.
5. IndraStra returns an authorization code to the exact registered redirect URI.
6. The client exchanges the code using the original PKCE verifier.
7. The authorization server issues an access token and, where appropriate, a refresh token.

Do not silently grant access merely because the user is already signed in to the portal. Consent must be explicit unless a narrowly defined, documented first-party policy is later approved.

The authorization UI must clearly identify IndraStra MCP, the client requesting access, the permissions requested and how the grant can be revoked.

## 8. Scopes and permissions

Initial proposed read-only scopes:

| Scope | Permission |
|---|---|
| `mcp:read` | General read-only MCP access |
| `articles:search` | Search the indexed publication catalogue |
| `articles:read` | Retrieve article records and latest publications |
| `status:read` | Read service, source and harvest status |

The final mapping should be explicit and tool-specific. Suggested initial mapping:

- `server_status`: `status:read`
- `search_indrastra`: `articles:search`
- `get_article`: `articles:read`
- `get_latest_articles`: `articles:read`
- `get_harvest_status`: `status:read`

A broad `mcp:read` scope may be offered as a convenience only if its exact permissions are documented. It must not bypass account status, tier restrictions, rate limits or quotas.

All current tools are read-only. Future write-capable tools must use separate, narrowly scoped permissions and a separate security review.

## 9. Token model and lifecycle

Recommended initial model: cryptographically random opaque access and refresh tokens, stored only as secure hashes in D1. This supports immediate revocation and avoids introducing JWT signing-key rotation and distributed revocation complexity into the first implementation.

Requirements:

- High-entropy, unguessable token values generated with a cryptographically secure random generator.
- Store only token hashes; never store or log raw access tokens, refresh tokens or authorization codes.
- Bind grants to account ID, client ID, resource/audience, scopes and issue/expiry times.
- Short-lived access tokens; choose and document the lifetime during implementation.
- Refresh-token rotation on every successful refresh.
- Detect refresh-token reuse and revoke the affected token family/grant.
- Revoke access and refresh credentials on user revocation, account suspension or applicable client disablement.
- Validate token expiry, revocation, audience, client, account status and scopes on every MCP request.
- Use constant-time comparisons where applicable.
- Return appropriate OAuth errors without leaking account or token existence.
- Never put tokens in query strings or URLs.

A later JWT access-token model may be evaluated if measured latency or scale justifies it. It is not a requirement for v1.

## 10. Proposed additive D1 data model

Final table names, indexes and retention periods are subject to schema review. The logical records required are:

- **OAuth clients:** client ID, registration method, metadata, redirect URIs, status and timestamps.
- **Authorization requests/codes:** hashed one-time code, client, account, redirect URI, PKCE challenge/method, resource, scopes, expiry and consumed timestamp.
- **OAuth grants:** account, client, resource, granted scopes, consent time, status and revocation time.
- **OAuth tokens:** hashed token, token type, grant, client, account, audience, scopes, expiry, revocation and token-family linkage.
- **OAuth audit events:** client registration, authorization approval/denial, token issuance/refresh/reuse detection, revocation and administrative actions.

Use foreign keys and indexes appropriate to the existing D1 conventions. Keep OAuth records separate from the existing API-token table so current API token semantics and integrations are not disturbed. Link both credential types to the same account and quota enforcement path.

All migrations must be additive and validated against a copy/test database before staging. No production D1 migration is authorized by this design document.

## 11. MCP authentication and backward compatibility

The MCP endpoint should accept two credential classes:

1. OAuth access tokens issued by the IndraStra authorization server.
2. Existing IndraStra API bearer tokens.

Credential validation must identify the token class safely and pass a normalized authenticated principal into the existing authorization/quota layer.

For both token types:

- Account must be active.
- Applicable tier and rate limits must be enforced.
- Daily quota must remain account-wide across all tokens and clients.
- Usage accounting must remain consistent.
- Revoked, expired, malformed or unknown tokens must be rejected.
- If an Authorization header is supplied but invalid, reject the request; do not silently fall back to anonymous access.

Do not weaken `MCP_AUTH_REQUIRED` for production. Any staging-only unauthenticated test mode must remain explicitly isolated and must not be treated as the production design.

## 12. Security and privacy requirements

Threat-model and test at least:

- Authorization-code interception and replay.
- PKCE downgrade or verifier mismatch.
- CSRF and authorization-response state validation.
- Redirect URI manipulation and open redirects.
- Client metadata SSRF and malicious metadata documents.
- Token theft, leakage, replay, refresh-token reuse and revocation races.
- Cross-client and cross-resource token substitution.
- Scope escalation and account/tier bypass.
- Registration abuse and denial-of-service.
- User consent spoofing and phishing.
- Account suspension and user-initiated grant revocation.
- D1 transaction/atomicity failures during code consumption and refresh rotation.

Logging must never include authorization codes, raw tokens, PKCE verifiers, client secrets, session cookies or sensitive query values. Audit events should record identifiers and outcomes without storing bearer credentials. Follow the existing project's data-retention and IP-logging policy; do not introduce raw identifiable IP retention as part of OAuth.

## 13. Proposed module boundaries

Illustrative structure; final names should follow existing repository conventions:

```text
src/
  auth/
    oauth/
      metadata.ts          # Protected-resource and AS discovery documents
      clients.ts           # CIMD, DCR and pre-registered clients
      authorize.ts         # Consent and authorization-code issuance
      token.ts             # Code exchange, refresh and token issuance
      revoke.ts            # Grant and token revocation
      validation.ts        # OAuth access-token validation
      storage.ts           # D1 persistence and atomic operations
      types.ts
  portal/
    ...                    # Existing account and Google sign-in flows
  mcp/
    tools.ts               # Existing MCP tools, unchanged
  index.ts                 # Minimal routing and principal handoff
```

The existing API-token validator should remain intact or be adapted through a small credential-dispatch layer. Avoid broad refactors of `src/index.ts` or portal routes.

## 14. Compatibility and acceptance matrix

Test actual client behavior; protocol conformance alone does not establish compatibility.

| Client | Target validation |
|---|---|
| ChatGPT custom MCP connector | Discovery, client registration, consent, authorization, tool listing and calls |
| Claude MCP integration | Remote transport, discovery, authorization and tool calls |
| MCP Inspector | Discovery, OAuth flow, token refresh and tool calls |
| VS Code / compatible IDE clients | Remote MCP and supported OAuth registration flow |
| Cursor / compatible IDE clients | Remote MCP and supported OAuth registration flow |
| Generic standards-based test client | Automated positive and negative OAuth/MCP test suite |

Each client may support a different subset of CIMD, DCR, pre-registration and remote transports. Record exact client version, date, transport and registration method in the test report. Do not claim universal compatibility based on one client.

## 15. Implementation phases

### Phase 0 — Design and audit
- Confirm current account/session schema and auth middleware.
- Review current MCP authorization specification and relevant RFCs.
- Finalize issuer/resource URLs, scopes, client registration policy, token lifetimes and consent UX.
- Produce a threat model and data migration plan.

### Phase 1 — Discovery and resource protection
- Implement protected-resource metadata.
- Implement authorization-server metadata.
- Return correct `WWW-Authenticate` challenges.
- Add discovery and negative tests without changing existing tool behavior.

### Phase 2 — Authorization server
- Implement client registration approach(es).
- Implement authorization-code flow, PKCE S256 and consent.
- Implement token exchange, refresh rotation and revocation.
- Add additive D1 migrations and audit events.

### Phase 3 — MCP integration
- Validate OAuth access tokens at the existing MCP boundary.
- Preserve existing API-token authentication.
- Enforce scopes and existing account-tier, rate-limit and quota rules.
- Keep production authentication mandatory.

### Phase 4 — Staging verification
- Run unit, integration, migration, security and protocol tests.
- Test all five existing tools with both API tokens and OAuth tokens.
- Test token expiry, refresh, revocation, reuse detection and account suspension.
- Validate at least ChatGPT, Claude and MCP Inspector; test IDE clients where their remote OAuth support permits.
- Confirm ingestion, harvesting and article data remain unaffected.

### Phase 5 — Production release
- Require explicit release approval.
- Back up production D1 and verify rollback steps.
- Apply only reviewed additive migrations.
- Configure production issuer/resource URLs and secrets.
- Deploy behind controlled release gates.
- Validate OAuth discovery, login, tool calls, quotas, logs and revocation before broad enablement.

## 16. Release acceptance criteria

The OAuth capability is ready for production only when all are true:

- MCP protected-resource metadata and authorization-server discovery pass conformance tests.
- Authorization-code flow requires PKCE S256 and exact redirect URI validation.
- Supported client registration methods are independently tested.
- Consent is explicit and grants are revocable.
- Access-token audience, scope, expiry and account status are checked.
- Refresh-token rotation and reuse detection work.
- Existing API tokens still authenticate and retain their existing semantics.
- All five existing MCP tools work with correctly scoped OAuth tokens.
- Account-wide quotas and per-token rate limits remain enforced.
- Invalid, expired, revoked, wrong-audience and insufficient-scope tokens are rejected.
- No secrets or bearer credentials appear in logs.
- Existing ingestion, harvest schedules, article counts and FTS index remain unaffected.
- Staging validation and independent security review are complete.
- Production release is separately approved.

## 17. Decisions to finalize before implementation

The following are design decisions, not yet implementation commitments:

1. **Issuer and resource URLs:** use the production origin `https://mcp.indrastra.com` and staging origin `https://indrastra-mcp-staging.indrastra1.workers.dev`, with environment-specific issuers and resource identifiers.
2. **Client registration:** support CIMD and DCR where compatible, plus controlled pre-registration. Confirm implementation order after reviewing target clients.
3. **Scopes:** adopt the proposed read-only scope set or simplify it if client interoperability requires a smaller set.
4. **Consent:** require explicit user consent for each client/resource/scope grant, with a dashboard page to review and revoke grants.
5. **Token lifetimes:** choose short access-token and refresh-token lifetimes based on the threat model and operational needs.
6. **Opaque tokens:** use hashed opaque tokens initially unless a documented performance or interoperability requirement favors JWTs.
7. **Storage and retention:** finalize D1 indexes, cleanup jobs and retention periods for codes, grants, tokens and audit events.
8. **Client compatibility baseline:** define minimum supported MCP transport and OAuth capabilities for each named client.

## 18. References

- [Model Context Protocol — Authorization specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)
- [RFC 9728 — OAuth 2.0 Protected Resource Metadata](https://www.rfc-editor.org/rfc/rfc9728)
- [RFC 8414 — OAuth 2.0 Authorization Server Metadata](https://www.rfc-editor.org/rfc/rfc8414)
- [RFC 7591 — OAuth 2.0 Dynamic Client Registration Protocol](https://www.rfc-editor.org/rfc/rfc7591)
- [RFC 7636 — Proof Key for Code Exchange (PKCE)](https://www.rfc-editor.org/rfc/rfc7636)
- [OAuth 2.1 draft](https://datatracker.ietf.org/doc/draft-ietf-oauth-v2-1/)

---

**Change control:** This document records the proposed architecture only. It does not authorize code changes, D1 migrations, secret changes, production configuration changes or deployment. Implementation begins only after the design decisions and acceptance criteria are reviewed.
