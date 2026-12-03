# IndraStra MCP

**Connecting IndraStra Knowledge to AI**

IndraStra MCP is a Model Context Protocol (MCP) server that provides AI assistants, agent platforms, and applications with structured discovery and retrieval access to IndraStra publications and knowledge resources.

## Project status

**Multi-source ingestion is deployed to staging. Production remains isolated and unchanged.**

### Staging status — 3 December 2026

- Worker: https://indrastra-mcp-staging.indrastra1.workers.dev/
- MCP endpoint: https://indrastra-mcp-staging.indrastra1.workers.dev/mcp
- Dedicated D1 database: `indrastra-mcp-staging-db`
- Migrations `0001` through `0005` are applied to staging only. Migrations 0004–0005 add the registration portal, hashed sessions/API tokens, usage accounting and account-wide daily quotas.
- Staging contains 3,610 articles and 3,610 indexed FTS5 documents: 3,600 Blogger articles and 10 Wiki pages with revision content.
- The source registry contains three enabled sources: IndraStra Global Atom, IndraStra OAI-PMH, and Wiki@IndraStra.
- Blogger historical backfill is not complete: its preserved checkpoint is `start-index=3601&max-results=50`, following an earlier source estimate of approximately 5,216 posts. The difference suggests roughly 1,616 potential records remain, subject to feed changes and deduplication. The adaptive page-size fix was verified by the successful 2 December 18:00 UTC harvest; subsequent six-hour runs will continue the backfill in bounded batches.
- Staging Cron runs every six hours (`0 */6 * * *`); each source has its own six-hour harvest interval.
- The first successful Wiki harvest imported 10 pages with revision content. An FTS search for `BMO` returned the expected Wiki page.
- The 2 December 12:00 UTC Blogger and OAI-PMH runs failed at the then-active 1 MB response limit. Adaptive Atom/RSS page-size reduction and an 8 MB OAI-PMH response budget have since been deployed. The 2 December 18:00 UTC run recovered: Blogger processed 360 records (350 added), Wiki processed 10 records (10 updated), and OAI-PMH checked 58 overlapping identifiers (0 changes). Cloudflare telemetry confirms the 3 December 00:00 UTC Cron event executed, but the dispatcher skipped sources because their last-success timestamps were 26–30 seconds short of six hours. A bounded 60-second Cron-jitter grace is now implemented and covered by tests; the next 06:00 UTC run (11:30 IST) will verify it. Staging deployment run `47030500139` deployed Worker version 57 and passed MCP, portal, bearer-authentication, quota and OAI-overlap acceptance. Follow-up run `47031122125` deployed Worker version 58 with the final portal-link hardening and passed the same checks. Both Cron restore PUTs reported success while subsequent GET checks remained empty; the schedule was restored manually after the first run. Workflow run `47038887024` completed the lock-aware cutover successfully: Worker version 61 is active, the Blogger ingestion-watermark migration is applied, the D1 harvest-control row is unpaused with no active lease, and the six-hour Cron schedule is confirmed. The next 06:00 UTC (11:30 IST) scheduled run will verify Cron-jitter handling, Blogger backfill progression and repeat-harvest idempotency.
- Live staging MCP acceptance passed initialization, `tools/list`, and all five MCP tools. The independent MCP Inspector CLI also discovered the tools and successfully called `server_status`.
- Live portal acceptance passed the registration and sign-in pages, public service-status page, and unauthenticated dashboard redirect.
- Public operational status: `/service-status`. Registration portal: `/register`; sign-in: `/login`; dashboard: `/dashboard`; account export: `/account/export`.
- MCP API bearer-token enforcement is enabled in the production configuration. Staging permits anonymous MCP access for acceptance testing; supplied invalid tokens are rejected.
- Live staging acceptance also created and removed a temporary account/token, verified bearer-token authentication, confirmed D1 usage accounting, and confirmed that the account-wide daily quota returns HTTP 429 when exhausted. Cleanup left zero test accounts, API tokens, or usage rows.
- Proposed initial production limits (pending approval) are Community 120/minute and 10,000/day, Institutional 600/minute and 100,000/day, and Partner 1,200/minute and 500,000/day. Per-minute limits are per token; daily quotas are account-wide and reset at 00:00 UTC. The proposed manual approval process for Institutional and Partner accounts is documented in `docs/registration-portal.md`.
- Latest code CI passed TypeScript, dependency audit, Wrangler type generation, Vitest and SQLite migration validation. All 13 inline CodeRabbit review threads have been resolved; a fresh CodeRabbit review was requested.
- ZeptoMail integration and transactional templates are implemented, including bounded idempotent retries. The dedicated Agent, sender-domain authentication and `ZEPTOMAIL_API_KEY` secret are not configured yet; registration email delivery remains disabled until that setup is complete.
- A third-party AI-client acceptance test, independent security review, and production schema/Worker rollback plan remain release gates.

Production Worker, production D1, production source enablement, production schedule, and the `mcp.indrastra.com` DNS/Worker route have not been changed.


## Configured sources

| Source | Type | Endpoint |
|---|---|---|
| IndraStra Global | Atom | [Blogger Atom feed](https://www.indrastra.com/feeds/posts/default?alt=atom) |
| IndraStra OAI-PMH | OAI-PMH | [OAI-PMH base URL](https://oai.indrastra.com/) |
| Wiki@IndraStra | MediaWiki RecentChanges Atom | [RecentChanges feed](https://wiki.indrastra.com/api.php?action=feedrecentchanges&days=7&feedformat=atom&hidebots=1&limit=10&urlversion=1) |

The ingestion registry supports Atom, RSS, OAI-PMH, and the MediaWiki page-enrichment adapter. Only the three sources above are currently registered in staging.

## Capabilities

- Search indexed IndraStra publications using FTS5 and BM25 ranking.
- Retrieve individual records and available bibliographic metadata.
- Discover latest publications.
- Filter search and latest-publication results by source ID and content type.
- Return canonical source URLs and source metadata.
- Harvest Atom and RSS feeds through registered endpoints.
- Harvest OAI-PMH records with resumption-token handling.
- Ingest MediaWiki RecentChanges and enrich page records with revision content.
- Maintain source-specific checkpoints, harvest history, retry behavior, and configured harvest intervals.
- Expose service status and harvest status through MCP tools.
- Provide public registration, email verification, passwordless sign-in, API-token management and account-data export.
- Enforce bearer-token authentication in production, tiered per-token rate limits and account-wide daily quotas.
- Expose a public operational status page at `/service-status`.

The retrieval service is read-only. It does not publish, edit, or delete content on IndraStra source platforms.

## Architecture

```
Blogger Atom/RSS ─┐
OAI-PMH ──────────┼──> Source registry and adapters
MediaWiki ────────┘             |
                                v
                     Cloudflare Worker scheduler
                                |
                                v
                      Cloudflare D1 registry
                                |
                                v
                       Articles + FTS5 index
                                |
                                v
                         MCP tools / HTTP
                                |
                                v
                   AI assistants and MCP clients
```

Cloudflare Workers and D1 are the initial infrastructure. Staging and production use separate databases and deployment environments. Staging deployment is triggered by changes to the development branch through GitHub Actions; production remains separately controlled. The staging scheduler runs every six hours and harvests registered sources whose individual interval has elapsed.

## MCP tools

- `server_status` — service, index, and source-registry status.
- `search_indrastra` — full-text search with optional source and content-type filters.
- `get_article` — retrieve a record by canonical URL or record ID.
- `get_latest_articles` — list recent records with optional source and content-type filters.
- `get_harvest_status` — inspect recent runs and source-specific checkpoints.

## Remaining pre-production work

- Verify the next scheduled Blogger, OAI-PMH and Wiki harvest after response-budget changes, including live repeat-harvest idempotency.
- Configure the dedicated ZeptoMail Agent, authenticate the sender domain, set the staging API secret, and test actual account lifecycle email delivery.
- Complete acceptance with an independent third-party MCP client beyond MCP Inspector.
- Complete an independent security review and abuse testing; define the Institutional/Partner tier approval workflow.
- Configure the `mcp.indrastra.com` custom domain and complete production release gates only after explicit approval.
- Complete staging soak testing before any production rollout.

## Relationship to IndraStra services

- **IndraStra ID** handles persistent identifiers and resolution. ARK integration is an optional future enhancement; this project does not depend on the ARK rebuild.
- **IndraStra MCP** provides AI-compatible discovery and retrieval.
- **IndraStra AI** may later use the same retrieval layer for a reader-facing conversational interface.

## Repository documentation

- [Architecture](docs/architecture.md)
- [Roadmap](docs/roadmap.md)
- [Feed ingestion details](docs/ingestion.md)
- [Multi-source ingestion](docs/multi-source.md)
- [Registration and access portal](docs/registration-portal.md)
- [Staging deployment](docs/staging.md)

## Development

Use Node.js 22 or later. Install locked dependencies with `npm ci`. Do not commit credentials or local environment files. Use Cloudflare secret management for deployment credentials and the staging harvest trigger token.

## Security

Do not disclose vulnerabilities in public issues. A dedicated security reporting process will be documented before production release.

## License

MIT. See [LICENSE](LICENSE).
