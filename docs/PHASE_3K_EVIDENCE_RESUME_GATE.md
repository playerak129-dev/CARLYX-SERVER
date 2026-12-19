# Phase 3K — Evidence verification and approval-gated resume proposal

## Scope
Adds pure Core-side contracts to verify reconciliation evidence bytes and evaluate whether a stale command may be presented for a separate resume approval.

## Evidence trust
- The verifier hashes actual UTF-8 content supplied by a trusted evidence adapter using SHA-256; a client-provided digest alone is insufficient.
- Expected digests must exactly match supplied artifacts. Missing, duplicate, unexpected, malformed, altered, and oversized artifacts are rejected.
- Limits: 12 artifacts, 64 KiB per artifact, 256 KiB total.
- This phase does not implement evidence storage, retrieval, provenance attestation, or a trusted adapter. Until that adapter exists, callers must not treat arbitrary browser/client content as trusted evidence.

## Resume gate
- Requires a reconcilable ledger candidate, non-terminal reserved or accepted state, and operator resolution confirm_not_executed.
- Binds the operator decision to the authenticated operator and exact ledger/command/worker/mission/action identities.
- Requires original action digest and command payload digest to remain identical; blocks idempotency conflicts and consumed approval IDs.
- Requires verified evidence matching the digests recorded in the operator audit.
- A second approval is separate, short-lived (maximum five minutes), actor-bound, and bound to the exact original action digest.
- Without approval: ready_for_approval. With valid approval: proposal.

## Explicit non-capabilities
This is a pure validation layer only. Even a valid approval returns dispatchAllowed=false. It does not create a new ledger reservation, dispatch, retry, resume, call a worker, or mutate PostgreSQL. Approval replay protection is represented as a trusted input (approvalIdAlreadyUsed) and must be backed by a durable unique constraint/store before any future execution implementation. No migration, production DB access, deployment, or merge is performed.

## Required before execution is implemented
1. Implement a trusted evidence adapter with provenance, immutable storage, retention, and access controls.
2. Persist one-time resume approvals with a unique approval ID and transactionally consume them.
3. Re-read and lock ledger plus audit rows at approval consumption; recompute all digests server-side.
4. Create a new idempotent ledger reservation with explicit operator approval and separate policy checks.
5. Add disposable-PostgreSQL concurrency/replay tests and independent verification before any worker dispatch.
