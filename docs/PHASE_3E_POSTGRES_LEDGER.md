# Phase 3E — Durable PostgreSQL command ledger

## Scope
This phase introduces a PostgreSQL-backed implementation of the existing command-ledger interface and a schema definition. It does not connect to a live database, run a migration, or change production data.

## Guarantees
- A unique constraint on worker + mission + action + idempotency key prevents duplicate reservations across processes.
- Reservation is performed inside a transaction.
- A repeated identical payload is reported as already reserved; a different payload for the same idempotency tuple is an idempotency conflict.
- Results can be recorded only once and only when command ID, worker ID, and action digest match the reservation.
- The implementation does not retry uncertain worker executions.

## Important limits
- The SQL file is a reviewed schema proposal, not an applied migration.
- A conservative recovery policy distinguishes fresh reservations, stale reservations, accepted acknowledgements, and consistent terminal results. It never re-dispatches automatically.
- The ledger refuses to persist an `accepted` acknowledgement as a terminal result; only `completed`, `failed`, or `needs_user` can close a mission action.
- A timeout remains an unknown outcome. Do not automatically send a replacement command until the previous command has been reconciled.
- The ledger key and payload digest are integrity/idempotency identifiers, not authentication.
- Database credentials must remain in Core's secret store and must never be passed to workers or the planner.

## Required before deployment
1. Review the schema and apply it only through a separately approved migration.
2. Test concurrent reservations against a disposable PostgreSQL database.
3. Connect the recovery policy to durable row loading and operator-visible reconciliation; no automatic re-dispatch until evidence proves the previous command did not execute.
4. Add retention, backup, monitoring, and least-privilege database role.
5. Keep network egress isolation and worker authentication gates from Phase 3D.

## Explicitly out of scope
No database connection is created here, no schema is applied, no deployment or spending occurs, and no PR is merged.
