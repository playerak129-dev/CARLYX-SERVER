# Phase 3O — Provenance-gated durable approval integration

## Objective
Connect the Phase 3M immutable evidence store, Phase 3N provenance verifier, and Phase 3L durable one-time approval store through a Core-only composition boundary.

## Flow
1. Core receives the immutable operator decision context and the expected evidence manifest.
2. Core reads each artifact by artifact ID, decision ID, and authenticated actor ID.
3. The evidence store re-hashes stored bytes and returns the persisted storage timestamp.
4. The provenance verifier checks decision/actor binding, ledger command identity, source metadata, timestamp bounds, expected digest set, and content hashes.
5. Only a valid `confirm_not_executed` resolution can reach durable approval issuance.
6. The approval store rechecks ledger/audit state transactionally and persists a one-time approval.

## Safety properties
- No worker-facing route, worker DB credentials, or direct worker access is added.
- Missing, corrupted, substituted, duplicated, or oversized evidence blocks issuance.
- Approval time must be current and expire within five minutes.
- The durable approval store remains responsible for transactional ledger/audit rechecks.
- This adapter does not consume approvals, create commands, dispatch, retry, or resume missions.
- Every successful result is an approval record only; `dispatchAllowed` is not granted.
- Stored `created_at` is the database persistence time, not proof of when the underlying event occurred.
- Hashes and metadata establish byte integrity and consistency, not factual truth or independent source authenticity.

## Validation
GitHub Actions must pass all jobs. PostgreSQL integration remains disposable CI-only; no production migration, Neon connection, or deployment is included.
