# Staging deployment

## Isolation

Staging uses its own Worker and D1 database:

- Worker: `indrastra-mcp-staging`
- URL: https://indrastra-mcp-staging.indrastra1.workers.dev/
- MCP endpoint: https://indrastra-mcp-staging.indrastra1.workers.dev/mcp
- D1: `indrastra-mcp-staging-db`
- D1 ID: `11500645-de2f-43ea-8a52-08f384c13937`
- Cron: `0 */6 * * *` (every six hours)
- Production Worker and production D1 are not used by staging.

The default Wrangler configuration is `indrastra-mcp-dev` for local development. Explicit `--env staging` and `--env production` are required for deployments.

## GitHub Actions deployment

The staging deployment is manual (`workflow_dispatch`) through **Actions → Deploy Staging → Run workflow**.

Configure these repository or staging-environment secrets before running:

- `CF_API_TOKEN`: Cloudflare API token with Worker deployment and D1 migration permissions scoped appropriately.
- `CF_ACCOUNT_ID`: Cloudflare account ID.

The workflow runs:

1. `npm ci`
2. `npm run typecheck`
3. `npm test`
4. Applies D1 migrations to the staging database.
5. Deploys the Worker using `wrangler deploy --env staging`.

## Manual staging harvest trigger

The Worker supports an authenticated manual trigger at `POST /admin/harvest`. This route is staging-only and requires the Cloudflare Worker secret `HARVEST_TRIGGER_TOKEN` plus the request header `Authorization: Bearer <token>`. It rejects non-POST methods, unauthorized requests, and concurrent harvests. It returns HTTP 202 Accepted and runs the harvest in the background using the Worker execution context. Progress is monitored through MCP harvest-status tooling and the staging D1 harvest-run records.

Never commit the token. It is configured as a Cloudflare secret on the staging Worker.

## Initial staging harvest — verified November 30, 2026

The first manual harvest was accepted and both source jobs completed successfully:

| Source | Status | Seen | Added | Updated |
|---|---|---:|---:|---:|
| Blogger Atom | Success | 450 | 450 | 0 |
| OAI-PMH | Success | 59 | 0 | 0 |

Database and index checks:

- `articles`: 450 records.
- `articles_fts`: 450 indexed records.
- FTS5 MATCH query returned article records.
- Atom checkpoint recorded next archive page at `start-index=451&max-results=50`.
- OAI-PMH source state and last-success timestamp recorded.
- No errors recorded for the two initial harvest runs.

Recent records were verified in D1, including articles published in late November 2026.

## First staging validation checklist

- [x] Root endpoint returns status JSON and identifies staging.
- [ ] MCP initialization completes through an external client.
- [ ] Tool discovery returns expected tools.
- [ ] Search handles no matches and matching results.
- [ ] Article retrieval returns metadata, content, and canonical URL.
- [ ] Harvest-status tool reports staging database state.
- [x] First Atom harvest completes and article counts are verified.
- [x] OAI-PMH harvest completes.
- [x] FTS index count matches article count.
- [ ] Automatic six-hour scheduled harvest execution is verified.
- [ ] Incremental/repeat harvest idempotency is verified.

## Safety

Do not deploy production from the staging workflow. Production deployment remains separate. Do not add Cloudflare credentials or the manual trigger token to repository files or commits. Keep staging bound only to its dedicated D1 database.
