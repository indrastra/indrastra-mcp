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

## First staging validation

After the deployment succeeds, test the staging Worker endpoint:

- Root status URL: `https://indrastra-mcp-staging.<workers-subdomain>.workers.dev/`
- MCP endpoint: `https://indrastra-mcp-staging.<workers-subdomain>.workers.dev/mcp`

The actual Workers subdomain is determined by the Cloudflare account.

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

Do not deploy production from the staging workflow. Production deployment remains a separate workflow/action. Do not add Cloudflare credentials to repository files or commits.
