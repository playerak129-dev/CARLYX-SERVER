# Phase 3I — Disposable PostgreSQL integration validation

## Objective
Close the verification gap left by Phase 3H's fake-Pool tests by running the actual audit SQL and store against an ephemeral PostgreSQL 16 service in CI.

## Coverage
- Creates an isolated random schema for each test run.
- Applies the proposed worker-ledger and operator-audit SQL only inside that disposable schema.
- Runs two concurrent operator decisions for one stale command and verifies that row locking plus the partial unique index permits exactly one final resolution.
- Verifies decision/evidence atomic persistence.
- Verifies UPDATE, DELETE, and TRUNCATE are rejected by append-only triggers.
- Verifies the deferred evidence constraint rejects a non-escalation decision with no evidence.

## Isolation and safety
- CI starts a throwaway PostgreSQL service; tests create and drop a uniquely named schema.
- No external database URL is stored as a secret or used.
- Local runs skip the integration test unless `CARLYX_TEST_DATABASE_URL` is explicitly set.
- This test suite does not connect to Neon, Render, production, or any user database.

## Limits
- A successful CI test validates the schema and tested transaction behavior on PostgreSQL 16, not production operational readiness.
- Authentication, tenant ownership, role grants, backup/restore, retention, and live evidence verification remain outside this phase.
- The schema remains a proposal and must still go through a separately reviewed migration process before any real deployment.
