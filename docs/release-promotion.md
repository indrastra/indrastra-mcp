# IndraStra MCP release promotion

Production is never deployed from a feature branch. The approved path is feature branch → staging release candidate → production-approved main.

## Branch roles

- `feature/*`: development. CI runs on every pushed branch and on pull requests targeting `main` or `release/staging`.
- `release/staging`: staging release candidate. Pushes deploy this exact branch to the staging Worker and staging D1.
- `main`: production-approved code. Production deployment is separately and manually authorized; its workflow checks out `main`.

## Standard release sequence

1. Create a feature branch from current `main`.
2. Implement and push changes. Wait for CI: dependency audit, Wrangler type generation, TypeScript, Vitest and migration validation.
3. Open a PR into `release/staging`. Review the diff, resolve review comments and merge only after CI passes.
4. The merge to `release/staging` automatically deploys to staging. Wait for the staging workflow to finish.
5. Run staging acceptance: portal sign-in/registration as applicable, API-token authentication, MCP initialize, `tools/list`, relevant tool calls, ingestion/checkpoint checks, and migration/data-integrity checks. Use test accounts and test tokens only.
6. After acceptance, open a promotion PR from `release/staging` to `main`. This promotes the exact tested commit; do not recreate or manually copy changes.
7. Review the promotion diff and CI checks. Merge the PR to `main`.
8. Open **Actions → Deploy Production**, select `main`, enter `RELEASE`, and run only after explicit release approval. The workflow re-runs checks, verifies production credentials and D1 baseline, applies migrations, deploys the Worker, provisions secrets and runs production smoke tests.
9. Verify production health, OAuth, authenticated MCP access and operational status. Monitor the first scheduled harvest after ingestion-related releases.

## Safety rules

- Never connect staging to production D1, production secrets, or real customer tokens.
- Never run production migrations manually as a substitute for the guarded workflow.
- Production D1 migrations must be additive and backward-compatible unless a separately reviewed migration plan authorizes otherwise.
- Do not enable a production ingestion source merely because it is enabled in staging. Source enablement is a separate production decision.
- Verify a production backup before any release containing a database migration. Preserve the export/bookmark and document restoration.
- A successful deployment is not proof of successful ingestion or customer-facing acceptance.
- If staging fails, fix the release candidate and redeploy staging. Do not promote a failing candidate.
- If production smoke tests fail, stop further releases, preserve logs and use the recovery procedure. Do not blindly roll back D1 migrations.

## Required release record

Record feature/PR links, tested commit SHA, CI run, staging deployment run, acceptance results, migration list, backup reference (if schema changes), production deployment run, and post-deployment verification.
