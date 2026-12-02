# IndraStra MCP

**Connecting IndraStra Knowledge to AI**

IndraStra MCP is a Model Context Protocol (MCP) server that provides AI assistants, agent platforms, and applications with structured discovery and retrieval access to IndraStra publications and knowledge resources.

## Project status

**Multi-source ingestion is deployed to staging. Production remains isolated and unchanged.**

### Staging status — 2 December 2026

- Worker: https://indrastra-mcp-staging.indrastra1.workers.dev/
- MCP endpoint: https://indrastra-mcp-staging.indrastra1.workers.dev/mcp
- Dedicated D1 database: `indrastra-mcp-staging-db`
- Multi-source registry migration `0003_multi_source_registry.sql` applied successfully through Wrangler.
- Migration preserved the baseline: 3,250 article rows, 3,250 FTS rows, 16 legacy harvest runs, and 2 legacy harvest-state records. The current run history has 24 runs after eight failed Wiki attempts; no Wiki articles have been imported.
- Registry contains three enabled sources: IndraStra Global Atom, IndraStra OAI-PMH, and Wiki@IndraStra.
- Staging Cron checks source schedules hourly; each source has its own six-hour harvest interval.
- Atom and OAI-PMH legacy checkpoints and last-success timestamps were preserved.
- Wiki RecentChanges Atom feed and revision API have been verified. The Wiki source is enabled in staging. Its first scheduled attempt exposed an unsupported fetch redirect mode; this was fixed with explicit non-following redirect rejection and redeployed. The next hourly harvest is awaiting confirmation.
- Health, registry landing page, MCP initialize, `tools/list`, and `server_status` JSON-RPC smoke tests passed. The independent MCP Inspector CLI also discovered all five tools and successfully called `server_status`. Staging invocation logs are enabled for scheduled-run diagnosis.
- CI passes with `npm ci`, zero high-severity npm audit findings, Wrangler type generation, TypeScript, Vitest, and disposable SQLite migration validation.

Production Worker, production D1, production source enablement, and production schedules have not been changed.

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

Cloudflare Workers and D1 are the initial infrastructure. Staging and production use separate databases and deployment environments. Staging deployment is controlled through a manual GitHub Actions workflow. The staging scheduler runs every six hours and harvests registered sources whose individual interval has elapsed.

## MCP tools

- `server_status` — service, index, and source-registry status.
- `search_indrastra` — full-text search with optional source and content-type filters.
- `get_article` — retrieve a record by canonical URL or record ID.
- `get_latest_articles` — list recent records with optional source and content-type filters.
- `get_harvest_status` — inspect recent runs and source-specific checkpoints.

## Remaining pre-production work

- Confirm a successful first scheduled Wiki harvest and verify that page records contain revision content.
- Complete acceptance with independent third-party MCP clients.
- Design and implement the separate user registration, authentication, and API-token management portal.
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
- [Staging deployment](docs/staging.md)

## Development

Use Node.js 22 or later. Install locked dependencies with `npm ci`. Do not commit credentials or local environment files. Use Cloudflare secret management for deployment credentials and the staging harvest trigger token.

## Security

Do not disclose vulnerabilities in public issues. A dedicated security reporting process will be documented before production release.

## License

MIT. See [LICENSE](LICENSE).
