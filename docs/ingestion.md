# IndraStra MCP — Feed ingestion

## Live source inspection

Source endpoints inspected on November 30, 2026:

### Blogger Atom

- Feed: `https://www.indrastra.com/feeds/posts/default?alt=atom`
- Blogger reported `openSearch:totalResults=5216` in the inspected response.
- `max-results=50` was verified to return 50 entries and a next-page link.
- Larger requests can produce very large XML responses; 50 is the initial archive page size.
- Atom entries include publication identifiers, titles, author, published/updated dates, alternate article URLs, categories, and full HTML content.

### OAI-PMH

- Base endpoint: `https://oai.indrastra.com/`
- `Identify` reports protocol 2.0, earliest datestamp 2015-03-07, no deleted-record support, and date-only granularity.
- `ListMetadataFormats` currently advertises `oai_dc`.
- The inspected `ListRecords&metadataPrefix=oai_dc` response contained 59 records and no resumption token.
- Dublin Core fields observed: title, creator, publisher, date, identifier, description, subject, language, and type.
- Descriptions contain article-length text in the inspected records. Atom remains preferred for rich HTML.

## Harvest behavior

- Scheduled harvest is configured for every three hours.
- Each scheduled Atom run refreshes the newest page (50 records).
- Archive backfill follows Blogger's `rel=next` links and processes up to eight additional pages per run.
- The archive checkpoint is stored in D1. When archive pagination reaches the end, checkpoint is marked complete and only the newest page is refreshed on subsequent runs.
- OAI-PMH is harvested independently and supports resumption tokens if the endpoint supplies them.
- Upstream transient failures (429 and 5xx) receive up to three attempts with exponential backoff and Retry-After support.
- URLs are validated against the expected feed hosts before requests are made.

## Normalization and source priority

Canonical article URL is the deduplication key.

- Atom is treated as the preferred source because it supplies richer article HTML.
- OAI-PMH can seed records and full text where Atom has not yet been harvested.
- Once a URL has an Atom record, later OAI harvests do not downgrade that record.
- Article content is stored in D1; abstract/excerpt is bounded for MCP search results.
- Content hashes are used for change detection.
- Categories are normalized from Atom categories and OAI setSpec/Dublin Core subjects.

## D1 tracking

- `articles`: normalized publication records.
- `harvest_runs`: run status, counts, timestamps, and errors.
- `harvest_state`: source checkpoint and last-success timestamp.

## Local development

Install dependencies and start the Worker:

```bash
npm install
npm run dev
```

To exercise scheduled events locally:

```bash
npm run dev:scheduled
```

With Wrangler's test-scheduled mode, invoke the local scheduled-event route according to the Wrangler output. Do not run the archive backfill against production D1 from local development without explicitly configuring the production binding.

## Deployment status

The D1 database has been provisioned and the initial schema applied. The Worker has not yet been deployed, so the first actual harvest and runtime verification are pending.
