# IndraStra MCP — Architecture

## Purpose

IndraStra MCP exposes IndraStra publications and publication metadata to compatible AI assistants, agent platforms, and applications through the Model Context Protocol (MCP).

The service is a read-only knowledge access layer. It does not generate answers using its own language model. The connected AI client remains responsible for reasoning and response generation.

## Design principles

- Use published IndraStra feeds as the initial source of truth.
- Preserve source URLs and metadata so retrieved material can be traced to its publication.
- Normalize records from multiple feeds without losing source identifiers.
- Make harvesting repeatable and idempotent.
- Keep the initial tool surface read-only.
- Keep credentials and operational secrets outside source control.
- Keep the MCP service independent of the IndraStra ID ARK server; add ARK identifiers later as optional metadata when the resolver integration is available.

## Initial sources

- Blogger Atom feed: https://www.indrastra.com/feeds/posts/default?alt=atom
- IndraStra OAI-PMH endpoint: https://oai.indrastra.com/

The feed formats, exposed metadata fields, pagination behavior, update datestamps, and deletion behavior must be inspected and tested before implementation assumptions are finalized.

## Logical architecture

```text
Blogger Atom feed ──────┐
                        ├──> Feed harvesters ──> Normalization
OAI-PMH endpoint ───────┘                           │
                                                    v
                                            Cloudflare D1
                                                    │
                                                    v
                                          Search/retrieval layer
                                                    │
                                                    v
                                             MCP endpoint
                                                    │
                                                    v
                                      Compatible AI clients/agents
```

## Proposed infrastructure

- Cloudflare Workers: HTTP service and MCP transport.
- Cloudflare D1: normalized article metadata and searchable content, subject to size/performance validation.
- Cloudflare Cron Triggers: scheduled harvesting.
- Cloudflare R2: optional storage for large article bodies or archived source payloads if D1 is not appropriate.
- Search: Cloudflare D1 FTS5 full-text indexing with triggers and BM25 ranking is the initial search implementation. Assess semantic/vector retrieval only after corpus size and query quality are measured.

These are proposed components, not yet deployed resources.

## Normalized article record

Initial proposed fields:

| Field | Purpose |
|---|---|
| record_id | Internal stable identifier |
| title | Publication title |
| author | Author or contributor |
| publication_date | Original publication date |
| abstract | Abstract or excerpt, when available |
| content | Full text when lawfully and technically available |
| url | Canonical public article URL |
| categories | Topics/tags |
| source | Atom or OAI-PMH |
| source_identifier | Identifier supplied by source |
| ark_identifier | Optional future IndraStra ID identifier |
| source_datestamp | Source update datestamp, if available |
| last_harvested | Time last successfully harvested |
| content_hash | Content fingerprint for change detection |

Fields may be nullable where a source does not supply the data. Do not fabricate missing metadata.

## Initial MCP tool set

1. `server_status` — report service version and health without exposing secrets.
2. `search_indrastra` — search the indexed publication corpus.
3. `get_article` — retrieve a publication by canonical URL or internal identifier.
4. `get_latest_articles` — return recent publications.
5. `search_by_topic` — discover publications by topic/category.
6. `find_related_articles` — find related records using available metadata and search signals.

Potential later tools: `search_by_author`, `compare_articles`, and `summarize_coverage`. Add only after retrieval behavior and evidence handling are tested.

## Citation and evidence behavior

Every returned publication should include its canonical URL and available bibliographic metadata. Search results should distinguish excerpts from full text. The service must not invent an article, author, date, quotation, or source identifier. Empty and partial results should be explicit.

## Security and operations

- No write or publishing tools in the initial release.
- Never expose environment variables, credentials, internal account identifiers, or database secrets through tools.
- Apply request limits and input validation.
- Bound result counts and response sizes.
- Set timeouts for upstream feed requests.
- Record harvest status and failures without logging secrets or unnecessary personal data.
- Provide readiness/health status separately from detailed diagnostics.

## Deployment model

Use local development and a staging Worker before production releases. Staging and production use separate Cloudflare Workers and D1 databases. Production releases are controlled separately from staging deployments.

### Production deployment status — 7 December 2026

- Production MCP endpoint: `https://mcp.indrastra.com/mcp` (live; Streamable HTTP).
- Production website and service-status page: `https://mcp.indrastra.com/` and `https://mcp.indrastra.com/service-status`.
- The `mcp.indrastra.com` custom domain and Worker route are configured for the production service.
- Production Cloudflare Worker and D1 database are deployed. Production D1 has migrations `0001` through `0010` applied, including the multi-source registry and account/ingestion support migrations.
- Production registry has three registered sources: `indrastra-blog` and `indrastra-oai` are enabled; `wiki-indrastra` is registered but disabled. The enabled sources have six-hour source-level harvest intervals.
- The production Worker scheduler runs every three hours; source-level intervals determine when each enabled source is due.
- The production retrieval interface requires bearer-token authentication and is read-only.

The above describes the current production configuration. The earlier proposed-infrastructure and initial-source sections in this document describe the original design baseline, not the current deployment state.

## Relationship to other IndraStra services

- IndraStra ID: persistent identifiers and resolution. MCP may expose ARK metadata later but does not depend on the ARK rebuild.
- IndraStra MCP: discovery, search, and retrieval for external AI clients.
- IndraStra AI: potential conversational interface for readers, using the same knowledge/retrieval layer in a later phase.


## Full-text search

- `articles_fts` is an FTS5 external-content virtual table backed by `articles`.
- Insert, update, and delete triggers keep the search index synchronized.
- `search_indrastra` uses sanitized token queries, OR matching, and BM25 weighting (title > abstract > article body > categories).
- The FTS5 migration has been applied to the provisioned D1 database and its insert/search/delete behavior was tested with a temporary record that was removed afterward.
