# IndraStra MCP — Multi-source Registry

## Goal

Replace the current two hard-coded ingestion endpoints with a registry-driven source model. Every registered feed has a stable source ID, source type, endpoint, enablement flag, priority, schedule interval, content type, and metadata configuration. Harvest history and checkpoints are tracked per source ID.

## Registry baseline

| Source ID | Name | Type | Endpoint | Status | Content type | Cadence |
|---|---|---|---|---|---|---|
| `indrastra-blog` | IndraStra Global | Atom | `https://www.indrastra.com/feeds/posts/default?alt=atom` | Enabled | Article | 6 hours |
| `indrastra-oai` | IndraStra OAI-PMH | OAI-PMH | `https://oai.indrastra.com/` | Enabled | Article | 6 hours |
| `wiki-indrastra` | Wiki@IndraStra | Atom | `https://wiki.indrastra.com/api.php?action=feedrecentchanges&days=7&feedformat=atom&hidebots=1&limit=50&urlversion=1` | Disabled pending endpoint validation | Wiki page | 6 hours |

The Wiki endpoint is a candidate configuration only. The current repository inspection could not verify the live endpoint response. Validate it against the live Wiki@IndraStra installation before enabling harvesting; the registry entry remains disabled. If it does not provide a compatible feed, use a supported MediaWiki API adapter or another verified export/feed endpoint.

## Architecture

1. **Registry:** D1 table `sources` is the authoritative list of ingestion sources.
2. **Adapters:** Atom, RSS, and OAI-PMH adapters parse each registered source into a shared normalized record shape.
3. **Validation:** HTTPS, approved IndraStra-host allowlisting, redirect rejection, XML-like content-type validation, timeout, and a 1 MB response-size cap protect registry Atom/RSS and OAI-PMH ingestion. Registry endpoints are not arbitrary URLs.
4. **Source-aware records:** Every record stores both a normalized source type and stable `source_id`. Canonical URL remains the deduplication key.
5. **Priority:** Richer/authoritative source data may update a record without downgrading higher-priority content. Priority is registry-managed and not inferred from feed arrival order.
6. **Run state:** Checkpoints and run status are keyed to source IDs. Atom pagination checkpoints can resume backfill; OAI-PMH resumption tokens are session-scoped and followed only within a harvest run, with fresh ListRecords requests on each scheduled run.
7. **Search:** Search and latest-record tools gain optional source and content-type filters; unfiltered queries search the entire IndraStra knowledge corpus.
8. **Admin:** Registry management remains protected and out of the public read-only MCP tool surface. No public MCP tool may create, modify, enable, disable, or delete source configuration.

## Planned adapter/source expansion

- Wiki@IndraStra (after live endpoint verification)
- Additional IndraStra RSS/Atom feeds
- Journal feeds
- OAI-PMH repositories
- E-books/catalogue and other structured publishing sources, using adapters appropriate to their source format


## Staging pre-migration baseline — 2 December 2026

The connected Cloudflare staging database was inspected read-only before applying migration 0003:

- Applied migrations: `0001_initial.sql`, `0002_articles_fts.sql`
- Articles: 3,250
- FTS rows: 3,250
- Harvest runs: 16
- Harvest-state rows: 2 (Atom and OAI-PMH)
- Existing Atom checkpoint: `start-index=3251` URL cursor
- Existing OAI-PMH last-success timestamp: `2026-12-02T06:00:24.767Z`
- FTS query for `IndraStra`: 2,918 matches

A D1 Time Travel bookmark was captured before migration: `00000013-00000000-00005135-3bdc202877ae19ecbe316cc9f6f9ba65`. A full `sqlite3_cli_only` export completed at that bookmark. The D1-compatible export format could not include the existing FTS5 virtual tables, so the SQLite CLI export is the full-schema archive. Migration 0003 was subsequently applied to staging through Wrangler on 2 December 2026 at 08:47 UTC. Post-migration checks confirmed 3,250 articles, 3,250 FTS rows, 16 harvest runs, 2 harvest-state rows, 3 registered sources, and the migration record. The counts and legacy checkpoints were preserved.

The staging Worker was deployed as version `e10f0639-a1d2-4867-98e7-8a35eefe5044` at [indrastra-mcp-staging.indrastra1.workers.dev](https://indrastra-mcp-staging.indrastra1.workers.dev). Its Cron schedule is now hourly (`0 * * * *`). Health, live registry landing-page, MCP initialize-handshake, tools/list, and server_status tool-call smoke tests passed using JSON-RPC over HTTP. The Wiki source is enabled in staging following live feed and revision API verification; its first scheduled harvest is still pending confirmation.

## Migration safety

Migration 0003 preserves article row IDs and existing harvested records, maps legacy Atom/OAI source values to stable source IDs, adds content type, recreates the external-content FTS5 table against the new articles table, restores maintenance triggers, and rebuilds the search index. It has not yet been applied or verified against staging. Apply and verify the migration in staging first. Do not apply to production before a staging migration check confirms row counts, FTS parity, search behavior, and harvest-state preservation.

## Implementation milestones

- [x] Branch created for feature work; default branch and production resources remain unchanged.
- [x] Registry schema and migration drafted.
- [ ] Validate migration in staging (row counts, FTS count, test queries, existing checkpoints).
- [x] Add registry schema and expose registered source summaries through `server_status` (requires migration).
- [x] Implement source registry access layer and registry-driven harvesting dispatch.
- [x] Refactor existing Atom/OAI harvest run and state writes to carry stable source IDs.
- [x] Add registry-driven dispatch for enabled sources, including registry-configured Atom/RSS and OAI-PMH endpoints.
- [x] Add generic Atom/RSS parsing and registry-configured harvesting. Wiki source endpoint remains unvalidated and disabled.
- [x] Add optional source ID and content-type filters to `search_indrastra` and `get_latest_articles`.
- [x] Add source metadata/content-type normalization for registry-configured Atom/RSS and OAI-PMH harvesting.
- [x] Add tests for source scheduling, dispatcher routing, disabled-source filtering, and isolated failures.
- [x] Add tests for endpoint allowlisting/SSRF rejection, per-source checkpoint isolation, canonical URL priority selection, and recovery after a failed dispatch.
- [x] Enforce registry priority in article upserts, including deterministic selection when multiple sources provide the same canonical URL in one batch.
- [x] Apply registry-configured source intervals in the dispatcher; the Cron trigger checks due sources hourly.
- [x] Commit `package-lock.json`, switch CI to `npm ci`, and enforce a high-severity dependency audit gate; latest CI confirms zero vulnerabilities.
- [ ] Deploy to staging and verify; production remains gated.



