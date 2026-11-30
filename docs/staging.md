# Staging deployment

## Isolation

Staging uses its own Worker and D1 database:

- Worker: `indrastra-mcp-staging`
- D1: `indrastra-mcp-staging-db`
- D1 ID: `11500645-de2f-43ea-8a52-08f384c13937`
- Cron: every six hours
- Production Worker and production D1 are not used by staging.

The default Wrangler configuration is `indrastra-mcp-dev` for local development. Explicit `--env staging` and `--env production` are required for deployments.

## GitHub Actions deployment

The staging deployment is manual (`workflow_dispatch`) through **Actions → Deploy Staging → Run workflow**.

Configure these repository or staging-environment secrets before running:

- `CF_API_TOKEN`: Cloudflare API token with Worker deployment and D1 migration permissions for this account.
- `CF_ACCOUNT_ID`: Cloudflare account ID.

The workflow runs:

1. `npm ci`
2. `npm run typecheck`
3. `npm test`
4. Applies D1 migrations to the staging database.
5. Deploys the Worker using `wrangler deploy --env staging`.

## Manual staging harvest trigger

The Worker supports an authenticated manual trigger at:

- `POST /admin/harvest`

This route is **staging-only**. It returns 404 outside the staging deployment and requires:

- Cloudflare Worker secret `HARVEST_TRIGGER_TOKEN`
- Request header `Authorization: Bearer <token>`

The handler rejects non-POST methods, unauthorized requests, and concurrent harvests. It runs Atom ingestion followed by OAI-PMH ingestion and returns the source results. The trigger returns HTTP 202 Accepted immediately and runs in the background using the Worker execution context. Monitor progress through the MCP `get_harvest_status` tool.

To configure the secret, open the Cloudflare dashboard for the `indrastra-mcp-staging` Worker, go to **Settings → Variables and Secrets**, add `HARVEST_TRIGGER_TOKEN` as a secret, and deploy/redeploy the Worker after setting it. Use a long random value and store it securely. Never commit the token.

Trigger example (run from a secure terminal; substitute the token without putting it into shell history if possible):

```bash
curl -X POST https://indrastra-mcp-staging.indrastra1.workers.dev/admin/harvest \
  -H "Authorization: Bearer $HARVEST_TRIGGER_TOKEN"
```

A successful response contains per-source counts (seen, added, updated, unchanged, pages). HTTP 207 indicates one or both sources failed or partially completed. HTTP 409 means a harvest is already running.

## First staging validation

After the deployment succeeds, test the staging Worker endpoint:

- Root status URL: `https://indrastra-mcp-staging.indrastra1.workers.dev/`
- MCP endpoint: `https://indrastra-mcp-staging.indrastra1.workers.dev/mcp`

Acceptance checklist:

- [ ] Root endpoint returns status JSON and identifies staging.
- [ ] MCP initialization completes.
- [ ] Tool discovery returns expected tools.
- [ ] Search handles no matches and matching results.
- [ ] Article retrieval returns metadata, content, and canonical URL.
- [ ] Harvest-status tool reports staging database state.
- [ ] First Atom harvest completes and article counts are verified.
- [ ] OAI-PMH harvest completes.
- [ ] FTS index count matches expected article count.
- [ ] Scheduled harvest execution is verified.

## Safety

Do not deploy production from the staging workflow. Production deployment remains a separate workflow/action. Do not add Cloudflare credentials or the manual trigger token to repository files or commits.
