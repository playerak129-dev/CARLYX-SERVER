# Phase 3N — Evidence-gated resume approval issuance

## Objective
Close the gap between a recorded operator reconciliation decision and the durable one-time approval store: an approval cannot be issued merely because a caller supplies a digest list.

## Changes
- PostgresResumeApprovalStore now constructs its evidence vault from the same PostgreSQL pool.
- Issue input no longer accepts verifiedEvidenceDigests from the caller.
- Before opening the approval transaction, the store loads evidence using the exact decision ID and authenticated actor.
- The vault must confirm the decision is confirm_not_executed, the actor matches both the audit and each stored artifact, all artifacts exist, sizes remain bounded, and actual bytes hash to the stored SHA-256 digests.
- The loaded ledger key must match the requested approval ledger key.
- Inside the transaction, Core still locks and rechecks the authoritative ledger and audit rows and compares the exact digest set.
- Approval issuance rejects already-expired or future-issued approvals. Maximum TTL remains five minutes.
- The existing consume transaction remains single-use and actor-bound.

## Security properties
- A caller cannot substitute a claimed digest list.
- Missing evidence, evidence stored under another actor, or a mismatched ledger cannot produce an approval.
- The evidence vault and approval store share the same configured PostgreSQL pool.
- Approval issue remains authorization persistence only; consume returns an authorization record only.
- Neither operation creates a command, reserves a new ledger entry, dispatches, retries, or resumes a mission.

## Validation
The disposable PostgreSQL integration test now applies the evidence-vault schema, persists actual evidence bytes before audit, verifies that wrong actor/ledger inputs are rejected, and exercises concurrent consumption and expiry.

## Remaining limits
- Source capture authenticity is still dependent on an upstream trusted adapter; source URLs are metadata only.
- The store is not exposed through a new HTTP route and is not connected to the dispatcher.
- Single configured operator identity is not multi-user or tenant authorization.
- Schema remains proposal-only; no production migration, DB access, deployment, merge, or spending.
