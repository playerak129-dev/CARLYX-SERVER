# Phase 3N — Evidence Provenance Engine

## Objective
Verify that evidence bytes and the metadata returned by the trusted Core storage adapter remain bound to the exact immutable operator decision and worker command under review.

## Implemented
- Pure verifier in `src/workers/evidence-provenance.ts`.
- Recomputes SHA-256 from UTF-8 content; never trusts a digest alone.
- Binds artifact decision ID and actor ID to the authenticated decision context.
- Binds worker-result source references to the exact ledger command ID.
- Checks expected source kind/reference, artifact uniqueness, bounded count and byte size.
- Checks recorded creation time against decision time and verifier clock with a bounded 30-second skew.
- Returns only verified digests and source kinds; no execution side effect.
- Unit tests cover valid provenance, identity substitution, source substitution, time anomalies, tampering, duplicates, missing content and size limits.

## Security interpretation
A successful result establishes byte integrity and consistency between the supplied provenance metadata, decision, and ledger command. It does **not** prove that a worker's statement is true, that the source device was uncompromised, or that an operator observation is independently authentic. The verifier trusts the Core adapter to load metadata from the append-only database; callers must not construct this metadata from worker-supplied fields.

## Not implemented
- No HTTP route or worker-facing evidence write path.
- No independent device attestation, signed worker receipt, trusted timestamping, or external evidence notarization.
- No automatic resume, dispatch, retry, or approval issuance.
- No database migration applied; Phase 3M schema remains a proposal.
- No production database, deployment, secrets, or live model provider access.

## Validation
Run through CI on the branch. A disposable PostgreSQL integration test remains responsible for validating persistence and append-only constraints; this phase adds pure provenance verification tests.
