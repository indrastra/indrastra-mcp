# IndraStra MCP release promotion

Production is never deployed from a feature branch. The approved path is feature branch → staging release candidate → production-approved main.

## Branch roles

- `feature/*`: development. CI runs on every pushed branch and on pull requests targeting `main` or `release/staging`.
- `release/staging`: staging release candidate. Pushes deploy this exact branch to the staging Worker and staging D1.
- `main`: production-approved code. Production deployment is separately and manually authorized and must target the immutable SHA recorded after staging acceptance.

## Standard release sequence

1. Create a feature branch from current `main`.
2. Implement and push changes. Wait for CI: dependency audit, Wrangler type generation, TypeScript, Vitest and migration validation.
3. Open a PR into `release/staging`. Review the diff, resolve review comments and merge only after CI passes.
4. A merge that changes a path watched by the staging workflow automatically deploys to staging. If no run is created (for example, a docs-only change), dispatch **Deploy Staging** manually from `release/staging`. In either case, verify the run's branch and checked-out commit SHA match the candidate; never rely on an earlier successful run.
5. Run staging acceptance: portal sign-in/registration as applicable, API-token authentication, MCP initialize, `tools/list`, relevant tool calls, ingestion/checkpoint checks, and migration/data-integrity checks. Use test accounts and test tokens only. Record the exact accepted `release/staging` commit SHA, CI run, and staging deployment run. Freeze further staging merges while preparing the promotion; if the branch advances, repeat acceptance for the new SHA. Record the exact accepted `release/staging` commit SHA, CI run, and staging deployment run. Freeze further staging merges while preparing the promotion; if the branch advances, repeat acceptance for the new SHA.
6. After acceptance, open a promotion PR from `release/staging` to `main`. Confirm the PR head SHA equals the accepted SHA. If it differs, do not promote until the new candidate has completed staging acceptance.
7. Review the promotion diff and CI checks. Merge the PR to `main`. Record the resulting `main` commit SHA and confirm it equals the accepted SHA before requesting a production release. Record the resulting `main` commit SHA and confirm it equals the accepted SHA before requesting a production release.
8. Open **Actions → Deploy Production**, select `main`, provide the exact approved `release_sha` input, enter `RELEASE`, and run only after explicit release approval. Verify `main` still points to that SHA. The workflow checks out that immutable SHA and refuses the run if it is not the current `main` head. It re-runs checks, verifies production credentials and D1 baseline, applies migrations, deploys the Worker, provisions secrets and runs production smoke tests.
9. Verify production health, OAuth, authenticated MCP access and operational status. Monitor the first scheduled harvest after ingestion-related releases.

## Safety rules

- Never connect staging to production D1, production secrets, or real customer tokens.
- Never run production migrations manually as a substitute for the guarded workflow.
- Production D1 migrations must be additive and backward-compatible unless a separately reviewed migration plan authorizes otherwise.
- Do not enable a production ingestion source merely because it is enabled in staging. Source enablement is a separate production decision.
- Verify a production backup before any release containing a database migration. Preserve the export/bookmark and document restoration.
- A successful deployment is not proof of successful ingestion or customer-facing acceptance.
- If staging fails, fix the release candidate and redeploy staging. Do not promote a failing candidate.
- If a production deployment fails after any D1 migration or Worker change, the release owner must stop further production dispatches, preserve the workflow logs and deployment SHA, and reconcile the live D1 migration history, Worker version, and required secrets before any retry. Restore service using a separately reviewed forward-fix or documented Worker rollback; do not blindly roll back D1 migrations. Smoke tests may not run if an earlier step fails.

## Required release record

Record feature/PR links, accepted `release/staging` SHA, CI run ID and head SHA, staging deployment run ID and checked-out SHA, acceptance results, promotion PR and resulting `main` SHA, production `release_sha`, migration list, backup reference (if schema changes), production deployment run, and post-deployment verification.
