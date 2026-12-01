# IndraStra MCP — Multi-source Registry

## Goal

Replace the current two hard-coded ingestion endpoints with a registry-driven source model. Every registered feed has a stable source ID, source type, endpoint, enablement flag, priority, schedule interval, content type, and metadata configuration. Harvest history and checkpoints are tracked per source ID.

## Registry baseline

| Source ID | Name | Type | Endpoint | Status | Content type | Cadence |
|---|---|---|---|---|---|---|
| `indrastra-blog` | IndraStra Global | Atom | `https://www.indrastra.com/feeds/posts/default?alt=atom` | Enabled | Article | 6 hours |
| `indrastra-oai` | IndraStra OAI-PMH | OAI-PMH | `https://oai.indrastra.com/` | Enabled | Article | 6 hours |
| `wiki-indrastra` | Wiki@IndraStra | Atom | `https://wiki.indrastra.com/index.php?title=Special:RecentChanges&feed=atom` | Disabled pending endpoint validation | Wiki page | 6 hours |

The Wiki endpoint is a candidate configuration only. Validate it against the live Wiki@IndraStra installation before enabling harvesting. If it does not provide a compatible feed, use a supported MediaWiki API adapter or another verified export/feed endpoint.

## Architecture

1. **Registry:** D1 table `sources` is the authoritative list of ingestion sources.
2. **Adapters:** Atom, RSS, and OAI-PMH adapters parse each registered source into a shared normalized record shape.
3. **Validation:** HTTPS, approved IndraStra-host allowlisting, redirect rejection, XML-like content-type validation, timeout, and a 1 MB response-size cap protect registry Atom/RSS ingestion. Registry endpoints are not arbitrary URLs.
4. **Source-aware records:** Every record stores both a normalized source type and stable `source_id`. Canonical URL remains the deduplication key.
5. **Priority:** Richer/authoritative source data may update a record without downgrading higher-priority content. Priority is registry-managed and not inferred from feed arrival order.
6. **Run state:** Checkpoints and run status are keyed to source IDs so feeds can be independently paused, retried, and resumed.
7. **Search:** Search and latest-record tools gain optional source and content-type filters; unfiltered queries search the entire IndraStra knowledge corpus.
8. **Admin:** Registry management remains protected and out of the public read-only MCP tool surface. No public MCP tool may create, modify, enable, disable, or delete source configuration.

## Planned adapter/source expansion

- Wiki@IndraStra (after live endpoint verification)
- Additional IndraStra RSS/Atom feeds
- Journal feeds
- OAI-PMH repositories
- E-books/catalogue and other structured publishing sources, using adapters appropriate to their source format

## Migration safety

Migration 0003 preserves article row IDs and existing harvested records, maps legacy Atom/OAI source values to stable source IDs, adds content type, recreates the external-content FTS5 table against the new articles table, restores maintenance triggers, and rebuilds the search index. It has not yet been applied or verified against staging. Apply and verify the migration in staging first. Do not apply to production before a staging migration check confirms row counts, FTS parity, search behavior, and harvest-state preservation.

## Implementation milestones

- [x] Branch created for feature work; default branch and production resources remain unchanged.
- [x] Registry schema and migration drafted.
- [ ] Validate migration in staging (row counts, FTS count, test queries, existing checkpoints).
- [x] Add registry schema and expose registered source summaries through `server_status` (requires migration).
- [x] Implement source registry access layer and registry-driven harvesting dispatch.
- [x] Refactor existing Atom/OAI harvest run and state writes to carry stable source IDs.
- [x] Add registry-driven dispatch for enabled sources, including registry-configured Atom/RSS endpoints; legacy IndraStra Blog and OAI adapters remain routed through existing functions.
- [x] Add generic Atom/RSS parsing and registry-configured harvesting. Wiki source endpoint remains unvalidated and disabled.
- [x] Add optional source ID and content-type filters to `search_indrastra` and `get_latest_articles`.
- [x] Add source metadata/content-type normalization for registry-configured Atom/RSS harvesting.\n- [ ] Make OAI-PMH adapter endpoint/source metadata registry-configurable.
- [ ] Expand tests for multiple source IDs, disabled sources, invalid endpoints, checkpoint isolation, deduplication, priority, and failures.
- [ ] Deploy to staging and verify; production remains gated.

