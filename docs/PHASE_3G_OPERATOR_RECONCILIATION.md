# Phase 3G — Operator reconciliation contract

## Objective
Introduce a strict, testable contract for a human operator to resolve ambiguous worker execution. This phase adds validation and a database schema proposal only.

## Allowed resolutions
- `confirm_not_executed`: operator has independently verified that execution did not occur.
- `confirm_completed`: operator has independently verified completion.
- `confirm_failed`: operator has independently verified failure.
- `escalate`: evidence is insufficient or contradictory; leave the mission unresolved.

Every decision is bound to the exact ledger key, command, worker, mission, action digest, and operator UUID. Non-escalation resolutions require at least one evidence SHA-256 digest. Rationale is mandatory.

## Safety properties
- Invalid and already-terminal recovery candidates cannot be resolved through this contract.
- Identity substitution is rejected.
- Evidence is referenced by digest; evidence content and its trustworthiness must be verified by a separate trusted Core service.
- This module does not write the audit table, mutate the command ledger, approve a new action, dispatch, retry, or resume a mission.
- In particular, `confirm_not_executed` is an audit assertion, not a dispatch authorization. A separate policy and explicit approval must govern any future resume operation.
- Actor UUID is an identifier only; production must bind it to authenticated operator identity and tenant/mission ownership.

## Database proposal
`db/schema/operator_reconciliation_audit.sql` is not applied. Before production adoption, add and test an append-only trigger, grant runtime role INSERT/SELECT only, verify FK and UUID types against the actual ledger schema, enforce tenant ownership, and test concurrent duplicate decisions.

## Tests and limitations
Unit tests cover identity binding, evidence requirements, escalation, terminal/invalid candidate rejection, and duplicate evidence references. They do not prove PostgreSQL constraints, authenticated identity, evidence authenticity, or operational workflow.

## Not performed
No database connection, migration, deployment, production data access, worker dispatch, retry, mission resume, PR merge, or spending.
