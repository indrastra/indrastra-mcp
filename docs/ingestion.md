# IndraStra MCP — Feed ingestion

## Live source inspection

Source endpoints inspected on November 30, 2026:

### Blogger Atom

- Feed: https://www.indrastra.com/feeds/posts/default?alt=atom
- Blogger reported approximately 5,216 posts in the inspected response.
- `max-results=50` was verified to return 50 entries and a next-page link.
- Larger requests can produce very large XML responses; 50 is the archive page size.
- Atom entries include publication identifiers, titles, author, published/updated dates, alternate article URLs, categories, and full HTML content.

### OAI-PMH

- Base endpoint: https://oai.indrastra.com/
- `Identify` reports protocol 2.0, earliest datestamp 2015-03-07, no deleted-record support, and date-only granularity.
- `ListMetadataFormats` currently advertises `oai_dc`.
- The inspected `ListRecords&metadataPrefix=oai_dc` response contained 59 records and no resumption token.
- Dublin Core fields observed: title, creator, publisher, date, identifier, description, subject, language, and type.
- Atom remains preferred for richer HTML article content.

## Harvest behavior

- Staging Cron is configured every six hours; production Cron is configured separately at three hours.
- Each scheduled Atom run refreshes the newest page (50 records).
- Archive backfill follows Blogger's `rel=next` links and processes up to eight additional pages per run.
- The archive checkpoint is stored in D1. When archive pagination reaches the end, checkpoint is marked complete and only the newest page is refreshed on subsequent runs.
- OAI-PMH is harvested independently and supports resumption tokens if the endpoint supplies them.
- Upstream transient failures (429 and 5xx) receive up to three attempts with exponential backoff and Retry-After support.
- URLs are validated against expected feed hosts before requests are made.

## Normalization and source priority

Canonical article URL is the deduplication key.

- Atom is the preferred source because it supplies richer article HTML.
- OAI-PMH can seed records and full text where Atom has not yet been harvested.
- Once a URL has an Atom record, later OAI harvests do not downgrade it.
- Article content is stored in D1; abstract/excerpt is bounded for MCP search results.
- Content hashes are used for change detection.
- Categories are normalized from Atom categories and OAI setSpec/Dublin Core subjects.

## D1 tracking

- `articles`: normalized publication records.
- `harvest_runs`: run status, counts, timestamps, and errors.
- `harvest_state`: source checkpoint and last-success timestamp.

## Initial staging harvest — verified November 30, 2026

- Atom run: success; 450 records seen, 450 added, 0 updated.
- OAI-PMH run: success; 59 records seen, 0 added, 0 updated.
- Total articles in staging D1: 450.
- FTS5 indexed records: 450.
- FTS5 MATCH test returned article rows.
- Atom checkpoint: next page begins at `start-index=451&max-results=50`.
- No errors recorded in the initial harvest runs.

The first harvest was manually triggered through the staging-only authenticated endpoint. The automatic six-hour Cron configuration is verified, but its first scheduled execution and repeat-harvest idempotency are still pending.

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

Use Wrangler's test-scheduled mode according to its output. Do not run archive backfill against production D1 from local development without explicitly configuring the production binding.

## Deployment status

Staging Worker is deployed and responding. The initial staging harvest has completed and the database and FTS index have been verified. Scheduled-harvest reliability, MCP client protocol tests, and production readiness remain pending.
