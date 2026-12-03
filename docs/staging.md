# Staging deployment

## Isolation

Staging uses its own Worker and D1 database:

- Worker: `indrastra-mcp-staging`
- URL: https://indrastra-mcp-staging.indrastra1.workers.dev/
- MCP endpoint: https://indrastra-mcp-staging.indrastra1.workers.dev/mcp
- D1: `indrastra-mcp-staging-db`
- D1 ID: `11500645-de2f-43ea-8a52-08f384c13937`
- Cron: `0 */6 * * *` (every six hours)
- Production Worker and production D1 are not used by staging.

The default Wrangler configuration is `indrastra-mcp-dev` for local development. Explicit `--env staging` and `--env production` are required for deployments.

## GitHub Actions deployment

The staging deployment runs on pushes to `feature/multi-source-registry` when runtime source, Wrangler configuration, dependencies, migrations, or the deployment workflow change. It can also be started manually through **Actions → Deploy Staging → Run workflow**.

Configure these repository or staging-environment secrets:

- `CF_API_TOKEN`: Cloudflare API token with Worker deployment and D1 migration permissions scoped appropriately.
- `CF_ACCOUNT_ID`: Cloudflare account ID.

The workflow runs dependency installation, dependency audit, Wrangler type generation, TypeScript, Vitest and SQLite migration validation; pauses the six-hour Cron during deployment; applies pending migrations to staging; deploys the Worker; runs live MCP, portal, bearer-token and daily-quota acceptance; and restores the six-hour Cron only after a compatible Worker deployment succeeds. It waits for Cron removal to propagate and active harvests to drain before applying schema migrations; if the Worker deployment and one retry both fail after migration, Cron remains paused for manual recovery. The restore step handles PUT, response-validation and GET failures inside bounded retry loops, then verifies the schedule with a follow-up GET instead of trusting only the PUT response. The D1 lease expires after five minutes if a Worker invocation terminates before releasing it.

Staging observability is enabled with query-string redaction. Application logs do not include bearer tokens, session credentials, email action tokens or client IP addresses.


## Manual staging harvest trigger

The Worker supports an authenticated manual trigger at `POST /admin/harvest`. This route is staging-only and requires the Cloudflare Worker secret `HARVEST_TRIGGER_TOKEN` plus the request header `Authorization: Bearer <token>`. It rejects non-POST methods, unauthorized requests, and concurrent harvests. It returns HTTP 202 Accepted and runs the harvest in the background using the Worker execution context. Progress is monitored through MCP harvest-status tooling and the staging D1 harvest-run records.

Never commit the token. It is configured as a Cloudflare secret on the staging Worker.

## Staging data and ingestion status — 3 December 2026

The initial 450-record Blogger harvest and 59-record OAI-PMH inspection are historical baselines. Subsequent Atom backfill increased the Blogger corpus to 3,600 records. The first successful Wiki@IndraStra harvest added 10 page records with revision content.

Current D1 state:

- `articles`: 3,610 records.
- `articles_fts_docsize`: 3,610 indexed documents.
- Blogger Atom: 3,600 records.
- Blogger historical backfill remains in progress. The preserved checkpoint is `start-index=3601&max-results=50`; an earlier source observation reported approximately 5,216 posts. The difference suggests roughly 1,616 potential records remain, subject to feed changes and deduplication. The six-hour schedule will continue bounded backfill batches after the response-size fix is verified.
- Wiki@IndraStra: 10 records.
- OAI-PMH: 469 records examined across nine runs, with 0 additions/updates. Live overlap validation found 58 HTTP identifiers in ListRecords and matched all 58 to existing Blogger canonical URLs; no unmatched identifiers were found.
- Registry sources: three enabled entries (Blogger Atom, OAI-PMH and Wiki RecentChanges Atom).
- D1 migrations `0001` through `0005` applied to staging only.
- Portal test accounts, API tokens and usage records: zero after automated cleanup.

The 2 December 12:00 UTC Blogger and OAI-PMH runs exceeded the previous 1 MB response cap. The Worker now uses adaptive Atom/RSS page-size reduction and an 8 MB OAI-PMH response budget. The first safe staging deployment (GitHub Actions run `47030500139`) completed successfully at 04:04 UTC, deployed Worker version 57, and passed MCP protocol, all-five-tool, portal-route, bearer-authentication, daily-quota and OAI-overlap acceptance. Its Cron PUT reported success, but a subsequent GET was empty; the six-hour trigger was restored manually and confirmed at 04:09 UTC. Follow-up run `47031122125` deployed Worker version 58 with the final portal-link/audit-failure hardening and passed the same acceptance checks. Its Cron restore PUT again reported success while GET remained empty. The latest workflow revision now retries and polls GET until the six-hour schedule is confirmed. Run `47038887024` completed the lock-aware cutover successfully: Worker version 61 is active, migration `0006_blogger_ingestion_watermark.sql` is applied, the control row is unpaused with no active lease, zero recent harvest runs remain, and the six-hour Cron schedule was confirmed by GET at 04:58 UTC. The workflow successfully paused both manual and scheduled harvest intake, drained the lease, passed staging acceptance, then restored intake and Cron. The next scheduled run at 06:00 UTC (11:30 IST) remains the live check for the 60-second Cron-jitter grace, Blogger checkpoint progression and repeat-harvest idempotency.

The 2 December 18:00 UTC run succeeded after the response-budget changes: Blogger processed 360 records (350 added), Wiki processed 10 records (10 updated), and OAI-PMH checked 58 overlapping identifiers (0 changes). Cloudflare telemetry confirms that the 3 December 00:00 UTC Cron event did execute (Worker event at 00:00:33 UTC, outcome `ok`), but the dispatcher skipped every source because each prior `last_success_at` was 26–30 seconds short of the strict six-hour interval. This was Cron scheduling jitter, not a missing Worker trigger. The dispatcher now allows a bounded 60-second early grace, with regression tests for the exact timing. The next scheduled execution is 06:00 UTC (11:30 IST) and will verify the fix.

## Live staging acceptance

- [x] Health and landing endpoints identify the staging service.
- [x] MCP initialize handshake and `tools/list` pass.
- [x] All five MCP tools pass the deployment acceptance checks.
- [x] MCP Inspector CLI independently discovers tools and calls `server_status`.
- [x] Search and article retrieval acceptance checks pass.
- [x] Harvest-status tool reports staging D1 state.
- [x] Registration and sign-in pages render.
- [x] Public operational status page at `/service-status` renders.
- [x] Unauthenticated dashboard and account-export routes redirect to sign-in.
- [x] Temporary D1 account/API token verifies bearer authentication against the live MCP endpoint.
- [x] Live D1 usage accounting and account-wide daily quota rejection (HTTP 429) pass; temporary account and token are deleted.
- [x] Migrations 0004 and 0005 apply successfully to staging and preserve existing ingestion data.
- [ ] Actual registration, verification and sign-in email delivery (blocked on ZeptoMail Agent and API secret).
- [x] 2 December 18:00 UTC scheduled harvest recovered after the response-budget changes.
- [x] Diagnose the 3 December 00:00 UTC Cron event: Cloudflare executed it successfully, but strict interval checks skipped all sources 26–30 seconds early.
- [x] Add a bounded 60-second early grace and regression tests.
- [ ] Verify the next scheduled execution at 06:00 UTC (11:30 IST).
- [ ] Live repeat-harvest idempotency across subsequent scheduled runs.
- [ ] Independent third-party AI-client integration beyond MCP Inspector.

## Portal staging configuration

The portal is deployed, but email-dependent account creation and passwordless sign-in remain unavailable until the dedicated ZeptoMail Agent is configured and the `ZEPTOMAIL_API_KEY` Cloudflare secret is set. See [registration portal setup](registration-portal.md).



## Safety

Do not deploy production from the staging workflow. Production deployment remains separate. Do not add Cloudflare credentials or the manual trigger token to repository files or commits. Keep staging bound only to its dedicated D1 database.
