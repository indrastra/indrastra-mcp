# IndraStra MCP — Roadmap

## Project objective

Build a reliable, read-only MCP service that lets compatible AI clients discover and retrieve IndraStra publications with traceable source URLs.

## Phase 0 — Repository and project foundation

- [x] Create public GitHub repository.
- [x] Add README and Node .gitignore through GitHub initialization.
- [x] Add Cloudflare-specific local-state and secret exclusions.
- [ ] Commit the initial application scaffold.
- [ ] Confirm runtime/package versions and MCP SDK approach.

## Phase 1 — Source inspection and feed ingestion

- [ ] Inspect the live Atom feed response and pagination.
- [ ] Inspect OAI-PMH Identify, ListMetadataFormats, ListSets, ListRecords, and GetRecord behavior.
- [ ] Determine supported metadata formats and datestamp granularity.
- [ ] Implement Atom parsing and incremental harvesting.
- [ ] Implement OAI-PMH harvesting, resumption tokens, and retry handling.
- [ ] Normalize records and deduplicate by source identifiers/canonical URLs.
- [ ] Add content hashing and update detection.
- [ ] Record harvest runs and failures.

Acceptance criteria:
- A repeat harvest does not create duplicate records.
- Updated source records are detected.
- Missing source fields remain null rather than being invented.
- Pagination/resumption-token handling is tested.
- Feed/network failures do not corrupt previously stored records.

## Phase 2 — Database

- [ ] Finalize D1 schema from observed feed fields.
- [ ] Add migrations and useful indexes.
- [ ] Store harvest checkpoints and per-source status.
- [ ] Test transactions and idempotent upserts.
- [ ] Decide whether full text belongs in D1 or optional R2 storage based on measured record sizes.

## Phase 3 — Search and retrieval

- [ ] Implement indexed keyword search.
- [ ] Implement article lookup by URL and source identifier.
- [ ] Implement latest-publications query.
- [ ] Implement topic/category search.
- [ ] Implement related-article retrieval.
- [ ] Return canonical URL and available metadata in every applicable result.
- [ ] Test empty, partial, ambiguous, and large result sets.

## Phase 4 — MCP tools and protocol testing

- [ ] Implement the read-only MCP tool surface.
- [ ] Validate tool input schemas and bounded outputs.
- [ ] Test initialization, tool discovery, invocation, errors, and transport behavior.
- [ ] Test using MCP Inspector and at least one independent MCP client.
- [ ] Test source traceability and hallucination-resistant empty-result behavior.

## Phase 5 — Staging and production

- [ ] Configure Cloudflare Worker and D1 staging resources.
- [ ] Configure secrets through Cloudflare, never source control.
- [ ] Add scheduled feed harvesting.
- [ ] Add observability and rate limiting.
- [ ] Deploy staging and complete acceptance tests.
- [ ] Configure production custom domain `mcp.indrastra.com`.
- [ ] Deploy production and publish a versioned release.

## Later enhancements

- Optional ARK identifier and resolver URL integration after the IndraStra ID resolver API is stable.
- Semantic/vector search after baseline keyword retrieval is measured.
- Compatibility matrix for ChatGPT, Claude, Gemini, coding assistants, and open-source clients, distinguishing confirmed direct connection from tested client-mediated use.
- Shared retrieval API for a future IndraStra AI website chatbot.

## Release gates

Do not call the service production-ready until feed synchronization, source attribution, protocol behavior, rate limiting, error handling, and staging tests have passed. Do not claim compatibility with a client until it has been tested through an actual supported connection path.
