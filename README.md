# IndraStra MCP

**Connecting IndraStra Knowledge to AI**

IndraStra MCP is a Model Context Protocol (MCP) server designed to provide AI assistants, agent platforms, and applications with structured discovery and retrieval access to IndraStra publications.

The project exposes publication search and retrieval tools with source URLs and available bibliographic metadata, allowing connected AI clients to work with IndraStra's published knowledge.

## Project status

**Staging deployed; initial harvest completed successfully. Scheduled-harvest reliability and MCP-client acceptance testing are in progress.**

### Verified staging milestone (November 30, 2026)

- Staging Worker deployed and responding: https://indrastra-mcp-staging.indrastra1.workers.dev/
- MCP endpoint: https://indrastra-mcp-staging.indrastra1.workers.dev/mcp
- Dedicated staging D1 database: `indrastra-mcp-staging-db`
- Manual staging harvest trigger authenticated and accepted.
- Atom harvest completed successfully: 450 records seen and added.
- OAI-PMH harvest completed successfully: 59 records seen, 0 added/updated.
- Staging article table contains 450 records.
- FTS5 index contains 450 indexed records and a live MATCH query returned results.
- Atom checkpoint advanced to start-index 451 (page size 50).
- No errors were recorded in the initial source harvest runs.
- Staging Cron is configured as `0 */6 * * *` (every six hours). The first automatic scheduled execution remains to be verified.
- Production resources remain isolated and untouched by staging validation.

The next acceptance milestone is to verify the next scheduled run, checkpoint advancement, repeat-harvest idempotency, and MCP tool behavior through an external MCP client.

## Initial data sources

- **Atom feed:** https://www.indrastra.com/feeds/posts/default?alt=atom
- **OAI-PMH:** https://oai.indrastra.com/

Live source inspection was completed on November 30, 2026. Blogger Atom reported approximately 5,216 posts; a 50-entry page size was verified for archive harvesting. OAI-PMH advertises `oai_dc`; the inspected ListRecords response returned 59 records. Atom is preferred for richer HTML article content.

## Capabilities implemented

- Search IndraStra publications.
- Retrieve articles and available metadata.
- Discover latest publications.
- Return canonical source URLs.
- FTS5 full-text search with BM25 ranking.
- Atom and OAI-PMH ingestion, normalization, deduplication, checkpointing, and run tracking.
- Read-only MCP retrieval service.

The initial service is read-only and does not publish, edit, or delete IndraStra content.

## Architecture

```
Atom + OAI-PMH
      |
      v
Feed ingestion and normalization
      |
      v
Cloudflare D1
      |
      v
FTS5 search and retrieval
      |
      v
MCP server
      |
      v
AI assistants and agent clients
```

Cloudflare Workers and D1 are the initial infrastructure. Separate staging and production databases exist in APAC. Staging is isolated and deploys through a manual GitHub Actions workflow. Staging harvests are scheduled every six hours; production is configured separately. Atom archive backfill processes the latest page plus up to eight archive pages per scheduled run. R2 and semantic search may be added only if measured requirements justify them.

## Relationship to IndraStra services

- **IndraStra ID** handles persistent identifiers and resolution. ARK integration is a future optional enhancement; this project does not depend on the ARK rebuild.
- **IndraStra MCP** provides AI-compatible discovery and retrieval.
- **IndraStra AI** may later use the same retrieval layer to power a reader-facing conversational interface.

## Repository documentation

- [Architecture](docs/architecture.md)
- [Roadmap](docs/roadmap.md)
- [Feed ingestion details](docs/ingestion.md)
- [Staging deployment](docs/staging.md)

## Development

Do not commit credentials or local environment files. Use Cloudflare secret management for deployment credentials and the staging harvest trigger token.

## Security

Please do not disclose vulnerabilities in public issues. A dedicated security reporting process will be documented before production release.

## License

MIT. See [LICENSE](LICENSE).
