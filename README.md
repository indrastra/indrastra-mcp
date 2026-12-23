# IndraStra MCP

[![IndraStra MCP MCP server – quality and maintenance score on Glama](https://glama.ai/mcp/servers/indrastra/indrastra-mcp/badges/card.svg)](https://glama.ai/mcp/servers/indrastra/indrastra-mcp)

**Connecting IndraStra Knowledge to AI**

IndraStra MCP is a production Model Context Protocol (MCP) server that gives AI assistants, research agents and compatible applications structured discovery and read-only retrieval access to IndraStra publications and knowledge resources.

## Production service

- **Website:** https://mcp.indrastra.com/
- **MCP endpoint:** https://mcp.indrastra.com/mcp
- **Transport:** Streamable HTTP
- **Authentication:** OAuth 2.1 authorization-code flow with PKCE for ChatGPT; API bearer tokens remain supported for other clients
- **Operational status:** https://mcp.indrastra.com/service-status
- **Account portal:** https://mcp.indrastra.com/register
- **Sign in:** https://mcp.indrastra.com/login
- **Dashboard:** https://mcp.indrastra.com/dashboard
- **Support:** support@indrastra.com

The production endpoint requires authentication. ChatGPT connects through the OAuth 2.1 authorization-code flow with PKCE (public client, token endpoint auth method `none`); existing API bearer tokens remain supported for other MCP clients. See [ChatGPT OAuth setup](docs/chatgpt-oauth.md). Clients must support remote Streamable HTTP MCP connections.

## Capabilities

- Search indexed IndraStra publications using full-text search (FTS5) and BM25 ranking.
- Retrieve individual records by canonical URL or record ID.
- Discover latest publications.
- Filter search and latest-publication results by source and content type.
- Return canonical source URLs and source metadata.
- Inspect source registry, recent harvest runs and source-specific checkpoints.
- Maintain scheduled, source-specific ingestion with retry and checkpoint handling.

The retrieval interface is read-only. It does not publish, edit or delete content on connected IndraStra source platforms.

## MCP tools

- `server_status` — inspect service, index and source-registry status.
- `search_indrastra` — search indexed publications, with optional source and content-type filters.
- `get_article` — retrieve an article by canonical URL or record ID.
- `get_latest_articles` — discover recent records, with optional source and content-type filters.
- `get_harvest_status` — inspect recent ingestion runs and source-specific checkpoints.

## Knowledge sources

The production source registry currently contains three sources:

| Source | Protocol | Production state |
|---|---|---|
| IndraStra Global | Blogger Atom | Enabled |
| IndraStra OAI-PMH | OAI-PMH | Enabled |
| Wiki@IndraStra | MediaWiki RecentChanges Atom | Registered; disabled |

Enabled sources are harvested on their configured intervals. The production Worker scheduler runs every three hours; source-level intervals govern when an individual source is due.

### Catalogue snapshot

As verified on **6 December 2026**, the production catalogue contained:

- 684 article records
- 684 full-text search index entries
- 684 distinct canonical URLs

These are dated operational figures, not a live guarantee. Consult the [service-status page](https://mcp.indrastra.com/service-status) for current operational information.

## Architecture

```
Blogger Atom ─────┐
OAI-PMH ──────────┼──> Source registry and ingestion adapters
MediaWiki Atom ───┘                 |
                                    v
                         Cloudflare Worker scheduler
                                    |
                                    v
                           Cloudflare D1 database
                                    |
                                    v
                            Articles + FTS5 index
                                    |
                                    v
                           MCP tools / HTTP endpoint
                                    |
                                    v
                        AI assistants and MCP clients
```

IndraStra MCP uses Cloudflare Workers and D1. Staging and production use separate databases and deployment environments. Production releases are controlled separately from staging deployments.

## Account access

The service provides account registration, sign-in, dashboard access and API-token management. Production MCP requests are authenticated using API bearer tokens. Usage limits and account-level quotas are enforced by the service.

## Security and service design

- Production MCP access is authenticated.
- Retrieval operations are read-only.
- Source ingestion is managed independently from client retrieval.
- Staging and production use separate data stores and deployment controls.
- Operational status is published at https://mcp.indrastra.com/service-status.

Do not include API tokens, credentials or other secrets in issues, pull requests or public documentation. Report security concerns to support@indrastra.com.

## Repository documentation

- [Architecture](docs/architecture.md)
- [Roadmap](docs/roadmap.md)
- [Feed ingestion](docs/ingestion.md)
- [Multi-source ingestion](docs/multi-source.md)
- [Registration and access portal](docs/registration-portal.md)
- [Staging deployment](docs/staging.md)

## Development

Use Node.js 22 or later. Install locked dependencies with `npm ci`. Do not commit credentials or local environment files. Use Cloudflare secret management for deployment credentials and environment-specific secrets.

## Relationship to IndraStra services

- **IndraStra MCP** provides AI-compatible discovery and retrieval of IndraStra knowledge.
- **IndraStra ID** handles persistent identifiers and resolution.
- **IndraStra AI** may use the retrieval layer for future reader-facing conversational experiences.

## License

MIT. See [LICENSE](LICENSE).
