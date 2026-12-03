# Agent Guidelines

These guidelines apply to all AI coding agents working in this repository. They are adapted from the Karpathy-inspired guidelines in https://github.com/multica-ai/andrej-karpathy-skills (MIT).

**Tradeoff:** Prefer caution over speed for non-trivial work. Use judgment for trivial changes.

## 1. Think Before Coding

- State material assumptions before implementation.
- Do not silently choose between materially different interpretations; ask when the choice affects scope, safety, or correctness.
- Surface uncertainty, inconsistencies, risks, and simpler alternatives.
- Stop and ask when required context is missing. Do not invent project state or claim unverified outcomes.

## 2. Simplicity First

- Implement the smallest change that fully meets the stated goal.
- Do not add speculative features, abstractions, configuration, or defensive handling without a concrete need.
- Prefer existing patterns and dependencies over new infrastructure.
- Reconsider any implementation that is substantially more complex than the problem requires.

## 3. Surgical Changes

- Change only files and lines needed for the requested outcome.
- Preserve unrelated behavior, comments, formatting, interfaces, and user-approved decisions.
- Do not perform drive-by refactors or remove pre-existing code merely because it appears unused.
- Clean up only artifacts made obsolete by your own changes.
- Keep production isolated: do not merge to `main`, deploy production, alter production DNS, or modify production data without explicit user approval.
- Keep all project work and commits on the explicitly selected feature branch unless the user directs otherwise.

## 4. Goal-Driven Execution

- Convert each non-trivial task into observable success criteria before implementation.
- For bug fixes, add or update a regression test that reproduces the failure, then make it pass.
- Run the narrowest relevant tests first, followed by required type checks, migration validation, and full CI as appropriate.
- Verify external effects directly (for example, actual staging D1 schema, Worker health, MCP tool calls, and Cron state) before reporting success.
- Distinguish clearly between implemented, CI-verified, staging-deployed, and production-deployed work.
- If a check fails, diagnose the failure and correct the cause before proceeding; do not hide or bypass failing checks.
- For multi-step tasks, provide a short plan and report evidence for each completion criterion.

## Project Safety Invariants

- Staging and production resources must remain separate.
- Pause and drain harvest activity before schema or Worker cutovers that could affect active writers.
- Do not claim a migration, deployment, schedule restoration, or ingestion test succeeded without direct evidence.
- Preserve historical ingestion checkpoints and article identity/deduplication behavior unless the task explicitly changes them.
