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

- [x] Inspect the live Atom feed response and pagination.
- [x] Inspect OAI-PMH Identify, ListMetadataFormats, and ListRecords behavior (GetRecord/ListSets remain to be checked).
- [x] Determine supported metadata format (oai_dc) and datestamp granularity (YYYY-MM-DD).
- [x] Implement Atom parsing and latest-page harvesting with archive checkpointing.
- [x] Implement OAI-PMH ListRecords parsing and resumption-token support.
- [x] Add transient-error retry/backoff for upstream feed requests.
- [x] Normalize records and deduplicate/upsert by canonical URL.
- [x] Add content hashing and update detection.
- [x] Record harvest runs and failures.

Acceptance criteria:
- A repeat harvest does not create duplicate records.
- Updated source records are detected.
- Missing source fields remain null rather than being invented.
- Pagination/resumption-token handling is tested.
- Feed/network failures do not corrupt previously stored records.

## Phase 2 — Database

- [x] Finalize initial D1 schema from observed Atom and OAI-PMH fields.
- [x] Add initial migration and indexes (migration applied to the Cloudflare D1 database).
- [x] Store Atom archive checkpoints and per-source harvest status.
- [ ] Test transactions and idempotent upserts.
- [x] Keep full article content in D1 for initial release; live feed article sizes were inspected.

## Phase 3 — Search and retrieval

- [x] Implement FTS5 indexed full-text search with BM25 ranking.
- [x] Implement article lookup by canonical URL and internal record identifier.
- [x] Implement latest-publications query.
- [ ] Implement dedicated topic/category search.
- [ ] Implement related-article retrieval.
- [x] Return canonical URL and available metadata in every applicable result.
- [ ] Test empty, partial, ambiguous, and large result sets.

## Phase 4 — MCP tools and protocol testing

- [ ] Implement the read-only MCP tool surface.
- [ ] Validate tool input schemas and bounded outputs.
- [ ] Test initialization, tool discovery, invocation, errors, and transport behavior.
- [ ] Test using MCP Inspector and at least one independent MCP client.
- [ ] Test source traceability and hallucination-resistant empty-result behavior.

## Phase 5 — Staging and production

- [x] Configure isolated Cloudflare Worker and D1 staging resources.
- [ ] Configure secrets through Cloudflare, never source control.
- [x] Configure scheduled feed harvesting (staging every 6 hours; production every 3 hours).
- [ ] Add observability and rate limiting.
- [ ] Deploy staging and complete acceptance tests (manual GitHub Actions deployment workflow prepared; credentials still required).
- [ ] Configure production custom domain `mcp.indrastra.com`.
- [ ] Deploy production and publish a versioned release.

## Later enhancements

- Optional ARK identifier and resolver URL integration after the IndraStra ID resolver API is stable.
- Semantic/vector search after baseline keyword retrieval is measured.
- Compatibility matrix for ChatGPT, Claude, Gemini, coding assistants, and open-source clients, distinguishing confirmed direct connection from tested client-mediated use.
- Shared retrieval API for a future IndraStra AI website chatbot.

## Release gates

Do not call the service production-ready until feed synchronization, source attribution, protocol behavior, rate limiting, error handling, and staging tests have passed. Do not claim compatibility with a client until it has been tested through an actual supported connection path.


## Live source observations (2026-11-30)

- Blogger Atom reports approximately 5,216 posts in `openSearch:totalResults`.
- Atom page size 50 was verified to return 50 entries and a next-page link. Larger page sizes can produce large XML responses; use 50 as the archive page size.
- OAI-PMH `Identify` reports protocol 2.0, earliest datestamp 2015-03-07, deletedRecord=no, granularity YYYY-MM-DD.
- `ListMetadataFormats` reports `oai_dc` only.
- `ListRecords&metadataPrefix=oai_dc` currently returned 59 records and no resumption token in the inspected response. Dublin Core descriptions contain full-text-like article content; the Atom feed is the preferred source for richer HTML article content.

## Current implementation progress

- [x] Cloudflare D1 database `indrastra-mcp-db` created in APAC.
- [x] Initial schema applied and verified.
- [x] Atom/OAI-PMH parser modules committed.
- [x] Batch upsert implementation committed.
- [x] Atom archive backfill checkpointing implemented.
- [x] Scheduled harvesting configured every 3 hours, with newest Atom page plus up to 8 archive pages per run.
- [x] Install dependencies, type-check, and run parser/schema tests in GitHub Actions CI.
- [ ] Deploy Worker and execute first real harvest.


## CI validation

- [x] GitHub Actions dependency installation completed.
- [x] `wrangler types` completed.
- [x] TypeScript `tsc --noEmit` completed successfully.
- [x] Vitest parser and schema tests completed successfully.
- [ ] Runtime/Worker deployment validation remains pending.


## Search implementation progress

- [x] FTS5 virtual table and maintenance triggers added in migration `0002_articles_fts.sql`.
- [x] Migration applied to the provisioned D1 database.
- [x] Live insert → MATCH query → delete verification completed; test record was removed.
- [x] MCP search tool now uses tokenized OR matching and BM25 ranking with title weighting.
- [ ] Full corpus harvest and relevance tuning remain pending.


## Staging preparation

- [x] Created isolated staging D1 database `indrastra-mcp-staging-db` (APAC).
- [x] Added Wrangler staging and production environments.
- [x] Added manual GitHub Actions staging deployment workflow.
- [x] Added staging migration step before Worker deployment.
- [x] Added staging validation checklist and deployment documentation.
- [ ] Configure GitHub staging environment secrets `CF_API_TOKEN` and `CF_ACCOUNT_ID`.
- [ ] Run manual staging deployment workflow.
- [ ] Verify Worker URL and MCP protocol.
- [ ] Execute first harvest and validate database/index counts.
