# IndraStra MCP registration and access portal

**Status:** Implemented on the development branch; staging validation and transactional email configuration remain in progress.

## Portal routes

| Route | Purpose |
|---|---|
| `/register` | Account registration form |
| `/api/register` | Create a pending account and send email verification |
| `/verify` | Display the email-verification confirmation |
| `/api/verify` | Consume the one-time verification token and activate the account |
| `/login` | Passwordless sign-in request |
| `/api/login` | Send a one-time sign-in link |
| `/login/continue` | Confirm a sign-in link |
| `/api/login/continue` | Consume the sign-in token and create a browser session |
| `/dashboard` | View account details, API tokens and usage |
| `/api/tokens` | Create an API token |
| `/api/tokens/revoke` | Revoke an API token |
| `/account/export` | Export account data as JSON |
| `/logout` | Revoke the current browser session |
| `/service-status` | Public operational status page |

The landing page links to registration, sign-in and service status.

## Security controls

- Email verification is required before an account becomes active.
- Login and verification links are single-use, stored as SHA-256 hashes, and expire after 15 and 30 minutes respectively. A previously issued link remains usable until its replacement has been accepted by the email provider; only then are superseded links consumed. Failures in predecessor cleanup or audit-event storage after provider acceptance are logged but never invalidate the newly delivered link.
- Browser sessions use random 256-bit tokens stored only as hashes; cookies are Secure, HttpOnly, SameSite=Lax and host-only.
- API tokens use the `is_test_` or `is_live_` prefix, are displayed once, and are stored only as SHA-256 hashes.
- Each account can have at most five active API tokens.
- Production MCP access requires an active bearer token. Staging permits anonymous MCP access for acceptance testing; supplied invalid tokens are still rejected.
- Registration and sign-in throttles use a hash of the normalized email address. MCP rate limits are keyed by API token ID, not client IP.
- Portal form submissions require same-origin Origin or Referer validation.
- Application logs do not record client IP addresses, bearer tokens, session tokens or email action tokens.
- Worker observability redacts query strings so one-time verification and sign-in tokens in email links are not retained in invocation URL logs.

## Initial access tiers

Limits are per account for daily quotas and per API token for per-minute rate limits.

| Tier | Per-token rate limit | Account daily quota |
|---|---:|---:|
| Community | 120 requests/minute | 10,000 requests/day |
| Institutional | 600 requests/minute | 100,000 requests/day |
| Partner | 1,200 requests/minute | 500,000 requests/day |

Daily quotas reset at 00:00 UTC. The account-wide counter prevents users from multiplying the daily allowance by creating multiple API tokens. Tier assignment currently defaults to Community; Institutional and Partner upgrades require administrative review. These are initial configurable limits, not a pricing commitment.

Cloudflare Worker rate-limit bindings are approximate and location-specific; the D1 account-wide daily counter provides the cross-token daily cap.

## Institutional and Partner tier approval — proposal

The following is the recommended operating policy; it is not yet enabled as an administrative workflow.

- **Community:** self-service default after email verification.
- **Institutional:** manual approval after confirming the institution, verified work email, organizational use case, expected request volume and an accountable technical contact.
- **Partner:** manual approval after confirming the partnership or agreement, integration purpose, expected volume, security contact and any applicable contractual requirements.
- Tier changes must be performed by an authorized IndraStra administrator, never by the account holder or an MCP client. Record the actor, account, previous tier, new tier, approval reason and timestamp in the audit log, then notify the account holder.
- Review elevated access periodically and downgrade or suspend it if the approval basis expires or the account repeatedly violates usage or security requirements.

The current portal does not yet expose an administrator role, approval queue or tier-change interface. Those controls must be implemented before Institutional and Partner self-service or production upgrades are enabled.

### Recommended initial production quota baseline — pending approval

| Tier | Per-token rate limit | Account daily quota |
|---|---:|---:|
| Community | 120 requests/minute | 10,000 requests/day |
| Institutional | 600 requests/minute | 100,000 requests/day |
| Partner | 1,200 requests/minute | 500,000 requests/day |

These are the existing configurable staging values and the recommended initial production baseline, not an approved production policy. Final approval is required before production launch; limits can be revised after observing legitimate demand and abuse patterns.

## Data retention and export

- Email action tokens are removed after expiry or 30 days after consumption.
- Expired or revoked browser sessions are removed after 30 days.
- API token usage aggregates are retained for 13 months.
- Account audit events are retained for 365 days.
- Account export includes account details, token metadata, usage aggregates and audit events. It excludes token hashes, raw API tokens, browser sessions and email action credentials.
- Deleting an account cascades its tokens, sessions, usage and email action tokens; audit records are anonymized by setting the account reference to NULL.

## Transactional email: ZeptoMail

The Worker uses the configurable Zoho CPaaS email endpoint (default `https://cpaas.zoho.com/v1.1/email`) with the Agent-specific `Zoho-enczapikey` authorization header. The endpoint can be set to the appropriate supported Zoho/ZeptoMail data-center host through `ZEPTOMAIL_API_URL`.

Expected sender identity: `mcp@indrastra.com` (must be verified in the dedicated Agent).

Required setup:
1. Create a dedicated ZeptoMail Agent named **IndraStra MCP**.
2. Authenticate `indrastra.com` for sending and verify the `mcp@indrastra.com` sender identity.
3. Generate the Agent's Send Mail API token.
4. Store the token as a Cloudflare Worker secret; do not commit it or paste it into chat:
   - Staging: `npx wrangler secret put ZEPTOMAIL_API_KEY --env staging`
   - Production: configure only before the production release.
5. Run the registration, verification, sign-in, token-notification and delivery-failure tests on staging.

The staging and production API endpoint and sender name/address are configured as non-secret Worker variables. The API token itself is a secret. Transient 408/429/5xx and network failures are retried up to three attempts with the same Zoho CPaaS idempotency key; redirects are rejected.

## Release gates still open

- Configure and verify the ZeptoMail Agent and staging API secret.
- Test actual email delivery and all account lifecycle routes on staging.
- Validate the new schema and Worker deployment on staging.
- Complete an independent security review, including account recovery, rate-limit behavior and abuse controls.
- Configure the production custom domain and deploy only after explicit release approval.
