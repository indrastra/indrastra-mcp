# IndraStra MCP — Roadmap

## Project objective

Build a reliable, read-only MCP service that lets compatible AI clients discover and retrieve IndraStra publications with traceable source URLs.

## Phase 0 — Repository and project foundation

- [x] Create public GitHub repository.
- [x] Add README and Node .gitignore through GitHub initialization.
- [x] Add Cloudflare-specific local-state and secret exclusions.
- [x] Commit the initial application scaffold.
- [x] Confirm runtime/package versions and MCP SDK approach.

## Phase 1 — Source inspection and feed ingestion

- [x] Inspect live Atom feed response and pagination.
- [x] Inspect OAI-PMH Identify, ListMetadataFormats, and ListRecords behavior (GetRecord/ListSets remain to be checked).
- [x] Determine supported metadata format (oai_dc) and datestamp granularity (YYYY-MM-DD).
- [x] Implement Atom parsing and latest-page harvesting with archive checkpointing.
- [x] Implement OAI-PMH ListRecords parsing and resumption-token support.
- [x] Add transient-error retry/backoff for upstream feed requests.
- [x] Normalize records and deduplicate/upsert by canonical URL.
- [x] Add content hashing and update detection.
- [x] Record harvest runs and failures.

## Phase 2 — Database

- [x] Finalize initial D1 schema from observed Atom and OAI-PMH fields.
- [x] Add initial migration and indexes.
- [x] Store Atom archive checkpoints and per-source harvest status.
- [x] Keep full article content in D1 for initial release.
- [x] Add regression tests proving same-content reharvests are unchanged, changed content updates in place, and lower-priority sources cannot overwrite preferred records.
- [ ] Verify repeat-harvest idempotency on the live staging schedule.

## Phase 3 — Search and retrieval

- [x] Implement FTS5 indexed full-text search with BM25 ranking.
- [x] Implement article lookup by canonical URL and internal record identifier.
- [x] Implement latest-publications query.
- [ ] Implement dedicated topic/category search.
- [ ] Implement related-article retrieval.
- [x] Return canonical URL and available metadata in applicable results.
- [ ] Test empty, partial, ambiguous, and large result sets.

## Phase 4 — MCP tools and protocol testing

- [x] Implement initial read-only MCP tool surface.
- [x] Implement server status, search, article retrieval, latest articles, and harvest status tools.
- [x] Add unit-level MCP tool contract tests for registration, input validation, parameter binding, empty searches, and degraded status.
- [x] Add HTTP transport test for MCP initialization through the Worker `/mcp` route.
- [x] Verify staging `initialize`, `tools/list`, and `server_status` calls over HTTP JSON-RPC.
- [x] Add automated MCP transport and tool-call tests for `tools/list` and all five tools.
- [x] Complete live staging protocol acceptance for initialize, tool discovery, status, search, latest records, article retrieval, and harvest status.
- [ ] Validate with at least one independent third-party MCP client.
- [ ] Test source traceability and empty-result behavior.

## Phase 5 — Staging and production

- [x] Configure isolated Cloudflare Worker and D1 staging resources.
- [x] Configure staging secrets through Cloudflare.
- [x] Configure a six-hour staging Cron dispatcher that honors each source's six-hour registry interval; production remains undeployed.
- [x] Deploy staging Worker and verify root endpoint.
- [x] Complete first manual staging harvest.
- [x] Verify initial article records and FTS index counts.
- [ ] Verify the next automatic scheduled harvest after response-budget fixes and confirm repeat-harvest idempotency.
- [x] Add a post-deployment staging acceptance workflow for initialize, `tools/list`, `server_status`, search, latest records, article retrieval, and harvest status.
- [x] Run and pass the post-deployment staging acceptance workflow for all five MCP tools.
- [x] Implement public root landing page with source coverage, refresh intervals, security, limitations, support, docs and GitHub links.
- [x] Add JSON health endpoint at `/health`.
- [x] Verify landing page and health endpoint on staging after deployment.
- [x] Enable Worker invocation logs in staging and production configuration; add structured MCP HTTP outcome logs without authorization headers or client IPs.
- [x] Implement per-token minute rate limits by tier and account-wide daily quotas; multiple tokens do not multiply the daily allowance. Registration and sign-in throttles are keyed by normalized-email hashes. Avoid IP-based keys because shared NAT and privacy proxies can group unrelated clients.
- [ ] Configure production custom domain `mcp.indrastra.com`.
- [ ] Deploy production and publish a versioned release.

## Live source observations (2026-11-30)

- Blogger Atom reported approximately 5,216 posts.
- Atom page size 50 returned 50 entries and a next-page link.
- OAI-PMH Identify reports protocol 2.0, earliest datestamp 2015-03-07, deletedRecord=no, granularity YYYY-MM-DD.
- ListMetadataFormats reports `oai_dc` only.
- The inspected ListRecords response contained 59 records and no resumption token.

## Current verified implementation and deployment progress

- [x] Production and staging D1 databases provisioned in APAC.
- [x] Initial schema and FTS5 migration applied and verified in staging.
- [x] Atom/OAI-PMH parsers, normalization, batch upserts, checkpoints, retries, and harvest-run tracking implemented.
- [x] FTS5 virtual table and maintenance triggers; 3,250 existing article records and 3,250 FTS rows verified immediately after migration 0003; current staging count is 3,610 articles and 3,610 FTS5 docsize entries (3,600 Blogger articles and 10 Wiki pages).
- [x] MCP retrieval tool surface implemented.
- [x] Staging Worker deployed and responding.
- [x] Staging manual trigger authenticated and accepted.
- [x] Initial staging Atom harvest (historical baseline): 450 seen and added, 0 updated; subsequent source backfill increased the preserved staging corpus to 3,250 records.
- [x] First staging OAI-PMH harvest: 59 seen, 0 added, 0 updated.
- [x] Staging D1 article count: 3,610 (3,600 Blogger articles and 10 Wiki pages).
- [x] Staging FTS5 docsize count: 3,610; MATCH queries verified for Blogger and Wiki records.
- [x] Atom checkpoint preserved at start-index 3601, page size 50.
- [x] OAI-PMH checkpoint and last-success state preserved.
- [x] Six-hour staging Cron and per-source six-hour intervals verified directly from Cloudflare.
- [x] 2 December 18:00 UTC scheduled harvest recovered after response-budget changes: Blogger 360 seen / 350 added; Wiki 10 seen / 10 updated; OAI-PMH 58 seen / 0 changed.
- [x] Diagnose 3 December 00:00 UTC Cron behavior from Cloudflare telemetry: Worker executed successfully, but strict interval checks skipped all sources by 26–30 seconds.
- [x] Add a bounded 60-second early grace to source scheduling and regression tests.
- [ ] Verify the next six-hour harvest at 06:00 UTC (11:30 IST).
- [ ] Verify live repeat-harvest idempotency across subsequent runs.
- [x] MCP initialize, tools/list, and server_status smoke tests passed over HTTP JSON-RPC.
- [ ] External third-party MCP-client protocol and tool acceptance tests.
- [ ] Define and exercise a production schema/Worker rollback strategy before any production migration.
- [ ] Production deployment and release gates.

## CI validation

- [x] GitHub Actions reproducible dependency installation with `npm ci` and committed `package-lock.json`.
- [x] npm audit gate (zero high/critical vulnerabilities).
- [x] Wrangler type generation.
- [x] TypeScript type-checking.
- [x] Vitest parser/schema tests.

## Phase 6 — Multi-source ingestion (pre-production requirement)

- [x] Replace single Atom/OAI endpoint configuration with a D1 source registry and stable source IDs.
- [x] Add generic Atom/RSS and OAI-PMH adapter dispatch.
- [x] Apply migration 0003 to staging after a D1 Time Travel bookmark and SQLite CLI export; preserve article/FTS counts, harvest history, and checkpoints.
- [x] Validate migration 0003 in disposable SQLite fixture (rowids, metadata, source/run/state mappings, FTS rebuild and triggers).
- [x] Verify the live Wiki RecentChanges feed and MediaWiki revision API; enable Wiki@IndraStra in staging after resolving canonical page-title casing.
- [x] Add source and content-type filters to search and latest-publication tools.
- [x] Test source failures, disabled-source dispatch, per-source intervals, endpoint allowlisting, independent checkpoints, canonical URL priority, and retry recovery.
- [x] Implement and CI-validate MediaWiki RecentChanges-to-page-content enrichment adapter.
- [x] Keep source administration private; MCP retrieval tools remain read-only.
- [x] Confirm the first successful scheduled Wiki harvest; 10 page records with revision content were imported and an FTS search returned the expected Wiki page.
- [ ] Complete Blogger historical backfill. Current preserved checkpoint: `start-index=3601&max-results=50`; the source previously reported approximately 5,216 posts, leaving roughly 1,616 potential records before deduplication. Continue in bounded batches.
- [x] Verify OAI-PMH overlap: a live ListRecords diagnostic found 58 HTTP identifiers and matched all 58 to existing Blogger canonical URLs; 0 unmatched. The 469 records examined across nine runs correctly produced no standalone OAI rows because Blogger has higher source priority.

See [multi-source registry design](multi-source.md).

## Phase 7 — Registration, authentication, and API-token portal

**Planned portal:** `mcp.indrastra.com`. Portal routes and the public status page are implemented on the development branch; staging deployment and email delivery validation remain open.

- [x] Registration form with full name, work email, optional organization, access purpose, and Terms/Privacy acceptance.
- [x] Require email verification before account activation and API-token issuance.
- [x] Implement passwordless email sign-in and secure browser session management.
- [x] Issue API tokens only to active verified accounts; display each new token only once.
- [x] Store only SHA-256 API-token hashes; never persist plaintext token values.
- [x] Implement token revocation and replacement-token creation, with a maximum of five active tokens per account.
- [x] Provide a dashboard for account details, token status, per-token usage, account-wide daily usage, and sign-out.
- [x] Implement account-data export without exposing hashes or session credentials.
- [x] Establish initial tiers and configurable limits: Community 120/min and 10,000/day; Institutional 600/min and 100,000/day; Partner 1,200/min and 500,000/day.
- [x] Enforce per-token minute limits and account-wide daily quotas; multiple API tokens do not multiply the daily allowance.
- [x] Add registration, verification, login, token issuance/revocation, and security audit events with 365-day retention.
- [x] Add scheduled cleanup for expired email tokens, sessions, usage counters, and old audit events.
- [x] Add a public operational status page at `/service-status`.
- [x] Pass live staging acceptance for registration/login pages, public status, session-gated dashboard, bearer-token authentication, D1 usage accounting, and account-wide daily quota rejection; temporary test account and token were deleted.
- [x] Address all five major and ten minor CodeRabbit findings in the current development branch; validate with CI and a fresh review before marking the review gate complete.
- [ ] Complete an independent security review and abuse testing.
- [ ] Define administrative workflow for Institutional and Partner tier approval and changes.
- [ ] Confirm final production quota policy before release.

### Transactional email integration — ZeptoMail (Zoho CPaaS)

**Initiation trigger reached:** Registration/authentication/API-token portal development has entered active implementation. Code integration and email templates are in place; the account-side Agent and secret configuration are now required.

- [ ] Create a dedicated ZeptoMail Agent named **IndraStra MCP**.
- [ ] Confirm sender-domain authentication and required SPF/DKIM configuration.
- [ ] Verify transactional sender identity `mcp@indrastra.com`.
- [ ] Generate the Agent-specific Send Mail API token.
- [ ] Store the token as the Cloudflare Worker secret `ZEPTOMAIL_API_KEY` for staging; configure production only before release.
- [x] Integrate the Zoho CPaaS email API into the Worker.
- [x] Create templates for verification, sign-in, token creation/revocation, quota notices, and security notifications.
- [x] Implement bounded retries for transient provider failures using a stable Zoho CPaaS idempotency key; reject provider redirects and test error handling.
- [ ] Test actual delivery and operational email logs on staging after the Agent secret is configured.

See [registration portal architecture and setup](registration-portal.md).

## Later enhancements

- Optional ARK identifier and resolver URL integration after the IndraStra ID resolver API is stable.
- Semantic/vector search after baseline keyword retrieval is measured.
- Compatibility matrix for AI clients, distinguishing confirmed direct connection from tested client-mediated use.
- Shared retrieval API for a future IndraStra AI website chatbot.

## Release gates

Do not call the service production-ready until feed synchronization, source attribution, protocol behavior, rate limiting, error handling, scheduled reliability, and staging tests have passed. Do not claim client compatibility until tested through an actual supported connection path.
