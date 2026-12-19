# Phase 3H — PostgreSQL operator audit persistence

## Delivered
- `PostgresOperatorAuditStore` locks the referenced command-ledger row with `SELECT ... FOR UPDATE`.
- It recomputes recovery state from the locked database record; it does not trust a caller-supplied candidate.
- It accepts decisions only when recovery policy returns `reconcile`.
- Parent decision and evidence digests are inserted in one transaction; a failed evidence insert rolls back the decision.
- It never updates the command ledger, dispatches, retries, or resumes a mission.
- A partial unique index permits only one non-escalation resolution per command; escalations remain append-only.

## Database protections proposed
- Separate evidence rows with digest format and uniqueness constraints.
- Deferred constraint trigger requires evidence for non-escalation resolutions.
- Triggers reject UPDATE, DELETE, and TRUNCATE on both audit tables.
- Runtime role must have INSERT/SELECT only, without ownership or mutation privileges.

## Limitations
- SQL is a schema proposal. No live PostgreSQL server, migration, or production database was accessed.
- Tests use a fake Pool; they do not prove PostgreSQL locking, deferred triggers, isolation, or concurrent unique-index behavior.
- Actor UUID is not authentication. Core must derive it from a verified operator session and enforce mission/tenant ownership.
- Evidence digests establish content identity only when checked against trusted storage; they do not prove evidence is truthful.
- `confirm_not_executed` does not authorize a retry. Resume requires a separate approval-gated workflow.

## Not performed
No DB connection, migration, deployment, production data access, dispatch, retry, mission resume, merge, or spending.
