# Phase 3F — Durable recovery read path

## Scope
Adds a bounded, read-only PostgreSQL scan for pending worker commands and evaluates each row with the conservative recovery policy from Phase 3E.

## Behavior
- Loads only `reserved` and `accepted` ledger rows, oldest first.
- Caps each scan at 200 rows; default is 50.
- Returns identifiers, action digest, and a recovery decision.
- Fresh reservations return `wait`.
- Stale reservations and accepted acknowledgements return `reconcile`.
- Contradictory or malformed records return `invalid`.
- The scan performs SELECT only. It does not mutate ledger rows, dispatch commands, retry work, or declare mission success.

## Security and operational boundaries
- The caller must be a trusted Core service; do not expose this method directly to browser clients or workers.
- The query intentionally omits command payloads, credentials, and result evidence.
- This is a recovery read API, not a complete operator workflow. Evidence retrieval, ownership/tenant scoping, audit events, and human resolution UI remain required before production use.
- PostgreSQL integration and concurrency behavior still require tests against a disposable PostgreSQL instance. Current tests use a deterministic fake Pool and do not prove database isolation or locking semantics.

## Not performed
No database connection, migration, deployment, production data access, automatic re-dispatch, or PR merge occurs in this phase.
