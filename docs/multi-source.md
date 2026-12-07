# IndraStra MCP — Multi-source Registry

## Goal

Replace hard-coded ingestion endpoints with a registry-driven source model. Every registered feed has a stable source ID, source type, endpoint, enablement flag, priority, harvest interval, content type, and metadata configuration. Harvest history and checkpoints are tracked per source ID.

## Current production registry — verified 7 December 2026

| Source ID | Name | Type | Endpoint | Production status | Content type | Interval |
|---|---|---|---|---|---|---|
| `indrastra-blog` | IndraStra Global | Blogger Atom | `https://www.indrastra.com/feeds/posts/default?alt=atom` | Enabled | Article | 6 hours |
| `indrastra-oai` | IndraStra OAI-PMH | OAI-PMH | `https://oai.indrastra.com/` | Enabled | Article | 6 hours |
| `wiki-indrastra` | Wiki@IndraStra | MediaWiki RecentChanges Atom | `https://wiki.indrastra.com/api.php?action=feedrecentchanges&days=7&feedformat=atom&hidebots=1&limit=10&urlversion=1` | Registered; disabled | Wiki page | 6 hours |

The production registry is authoritative for production ingestion. The Blogger Atom and OAI-PMH sources are enabled; Wiki@IndraStra remains registered but disabled in production. The same source registry model is used in staging, where Wiki ingestion has been enabled for acceptance testing.

### Production migration and deployment state — verified 7 December 2026

- Production D1 migrations `0001_initial.sql` through `0010_blogger_scan_watermark.sql` are applied.
- The production Worker and D1 database are deployed separately from staging.
- The production MCP endpoint is live at `https://mcp.indrastra.com/mcp` over Streamable HTTP.
- The production custom domain and Worker route are configured.
- The production Worker Cron schedule runs every three hours (`0 */3 * * *`); each source is harvested only when its configured six-hour interval is due.
- Production source enablement is unchanged by this documentation update. Wiki ingestion remains disabled in production.

## Architecture

1. **Registry:** D1 table `sources` is the authoritative list of ingestion sources.
2. **Adapters:** Atom, RSS, OAI-PMH, and MediaWiki page-enrichment adapters normalize records into a shared schema.
3. **Endpoint security:** HTTPS-only, approved IndraStra host allowlisting, redirect rejection, XML-like content-type validation, timeout, and bounded response sizes: 1 MB for Atom/RSS with adaptive page-size reduction, and 8 MB for OAI-PMH. Registry endpoints are not arbitrary URLs.
4. **Source-aware records:** Each record stores a normalized source type and stable `source_id`. Canonical URL remains the deduplication key.
5. **Priority:** Lower numeric registry priority wins. Same-source refreshes are allowed; competing sources cannot overwrite a higher-priority record. In-batch duplicate canonical URLs are resolved deterministically.
6. **Run state:** Checkpoints and run status are keyed to source IDs. Atom pagination checkpoints resume backfill. OAI-PMH resumption tokens are session-scoped and followed only within a harvest run.
7. **Scheduling:** The staging Worker Cron runs every six hours. Each source is harvested only when its configured interval has elapsed.
8. **Search:** Search and latest-record tools support optional source and content-type filters. Unfiltered queries search the full IndraStra corpus.
9. **Admin:** Registry management remains private and outside the public read-only MCP tool surface. No public MCP tool can create, modify, enable, disable, or delete source configuration.

## Wiki endpoint validation

The live MediaWiki RecentChanges Atom feed and revision API both returned HTTP 200 during verification on 2 December 2026. The feed returned 50 RecentChanges entries. A sampled batch of five page titles returned four existing pages; one title differed in capitalization from the canonical MediaWiki page title.

The adapter now reads the exact page title from the RecentChanges revision URL rather than trusting the display title. A regression test covers this case. The Wiki source was enabled in staging after this verification. Its first successful scheduled harvest imported 10 pages with revision content; a subsequent FTS query for `BMO` returned the expected page. Repeat-harvest stability remains part of the next scheduled acceptance run. Keep production Wiki ingestion disabled until all staging release gates pass.

## Staging baseline and rollout — 2 December 2026

Before migration 0003, the connected staging D1 database contained:

- Applied migrations: `0001_initial.sql` and `0002_articles_fts.sql`
- 3,250 articles and 3,250 FTS rows
- 16 harvest runs
- 2 harvest-state rows (Atom and OAI-PMH)
- Atom checkpoint at `start-index=3251`
- OAI-PMH last-success timestamp: `2026-12-02T06:00:24.767Z`
- 2,918 matches for an FTS query on `IndraStra`

A D1 Time Travel bookmark was captured before migration: `00000013-00000000-00005135-3bdc202877ae19ecbe316cc9f6f9ba65`. A full `sqlite3_cli_only` export completed at that bookmark. The D1-compatible export format could not include the existing FTS5 virtual tables, so the SQLite CLI export was retained as the full-schema archive.

Migration 0003 was applied to staging through Wrangler on 2 December 2026 at 08:47 UTC. Post-migration verification confirmed:

- 3,250 articles
- 3,250 FTS rows
- 16 harvest runs
- 2 harvest-state rows
- 3 registered sources
- Migration record present

The corpus, FTS row count, harvest history, and legacy checkpoints were preserved. Subsequent Wiki ingestion increased both article and FTS counts to 3,260, with no duplicate canonical URLs and no orphaned FTS rows in the latest integrity audit.

The staging Worker was deployed as version `69a6051b-adc2-474b-90aa-236681eaf5bf` at [indrastra-mcp-staging.indrastra1.workers.dev](https://indrastra-mcp-staging.indrastra1.workers.dev). Its Cron schedule is every six hours (`0 */6 * * *`). Staging Worker Observability is enabled with invocation logs for diagnosing scheduled runs. Health, registry landing page, MCP initialize handshake, `tools/list`, and all five MCP tool calls passed in the post-deployment staging acceptance workflow. The independent MCP Inspector CLI also connected over Streamable HTTP, discovered all five tools, and successfully invoked `server_status`.



The initial scheduled Wiki attempts exposed three runtime issues: Cloudflare Workers do not support `redirect: "error"` without a compatibility flag; the 20-entry feed exceeded the 1 MB response cap; and the separate MediaWiki revision API fetch used the same unsupported redirect mode. Both feed and revision API requests now use `redirect: "manual"` and explicitly reject 3xx responses without following them. The configured feed limit is 10 entries, keeping the feed within the bounded-response design. Regression tests cover both redirect paths; CI passed and the corrected Worker was deployed.



Eight failed Wiki attempts remain in the staging run history, followed by a successful run that imported 10 Wiki pages with revision content. The current run history has 27 entries: 16 preserved legacy runs, 9 Wiki attempts (8 failed and 1 successful), and 2 later Atom/OAI-PMH failures. Staging now contains 3,260 articles and 3,260 FTS rows: 3,250 Blogger articles and 10 Wiki pages. The 12:00 UTC run on 2 December failed for Blogger Atom and OAI-PMH because responses exceeded the then-active 1 MB limits. Worker version 29 was deployed at 15:31 UTC with adaptive Atom/RSS page-size reduction, an 8 MB OAI-PMH response cap, and structured MCP transport logs. The next six-hour scheduled run is pending verification.

## Migration safety

Migration 0003 preserves article row IDs and existing harvested records, maps legacy Atom/OAI values to stable source IDs, adds content type, recreates the external-content FTS5 table against the rebuilt articles table, restores maintenance triggers, and rebuilds the search index.

Migration 0003 was initially applied and verified in staging, then included in the production migration history. Production D1 currently records migrations `0001` through `0010` as applied. Production Worker, D1 database, custom domain, and scheduler are deployed. The production source registry has Blogger Atom and OAI-PMH enabled and Wiki@IndraStra registered but disabled. The staging-only Wiki acceptance results below do not imply that Wiki ingestion is enabled in production.

## Implementation milestones

- [x] Registry schema and migration drafted and implemented.
- [x] Source registry access layer and registry-driven harvesting dispatch.
- [x] Generic Atom/RSS and OAI-PMH endpoint handling.
- [x] MediaWiki RecentChanges parsing and page-content enrichment.
- [x] Canonical page-title extraction from revision URLs and duplicate-page collapse.
- [x] Stable source IDs on article, harvest-run, and harvest-state records.
- [x] Per-source harvest intervals and hourly due-source dispatcher.
- [x] Deterministic registry-priority enforcement and canonical URL deduplication.
- [x] Source and content-type filters for search and latest-publication tools.
- [x] Endpoint allowlisting and SSRF/redirect protections.
- [x] Tests for source scheduling, disabled-source filtering, endpoint rejection, independent checkpoints, priority selection, dispatch failure isolation, and retry recovery.
- [x] Migration 0003 validation in disposable SQLite, including rowids, metadata, source/run/state mappings, FTS rebuild, and triggers.
- [x] Migration 0003 applied to staging with backup and post-migration parity verification.
- [x] Staging Worker deployed and health/landing-page/MCP JSON-RPC smoke tests passed.
- [x] Committed `package-lock.json`; CI uses `npm ci`.
- [x] CI dependency audit gate; latest audit reports zero vulnerabilities.

## Remaining work

- [ ] Confirm the first successful scheduled Wiki harvest; verify page records contain revision wikitext and are searchable by source/content type.
- [ ] Verify repeat-harvest idempotency and automatic scheduled harvest behavior.
- [x] Test MCP discovery and tool invocation with the independent MCP Inspector CLI over Streamable HTTP.\n- [ ] Complete end-user client acceptance with ChatGPT, Claude Desktop, or another configured MCP client.
- [ ] Add production observability and rate limiting.
- [ ] Design and implement the separate registration, authentication, and API-token management portal.
- [x] Production migration and deployment completed before all staging soak and acceptance gates were closed. This records the actual rollout sequence; it does not mark the remaining acceptance work below as complete.

