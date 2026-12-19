# Phase 3M — Trusted evidence storage

## Objective
Persist actual bounded evidence bytes referenced by an immutable operator reconciliation decision. A digest without retained bytes cannot be independently reviewed later.

## Implementation
- PostgreSQL artifact table stores immutable identity, decision/actor binding, SHA-256 digest, fixed UTF-8 plain-text media type, source kind/reference, and raw bytes.
- Store recomputes SHA-256; caller-supplied digests are never accepted.
- Store requires the authenticated actor to match the immutable audit decision and requires the computed digest to exist in that decision's evidence set.
- Per-decision advisory transaction lock serializes quota checks. Maximum 12 artifacts and 256 KiB aggregate; each artifact is capped at 64 KiB.
- Read path is internal to Core, requires artifact/decision/actor identities, and re-hashes bytes before returning content.
- SQL foreign keys bind artifacts to audited digests. UPDATE, DELETE, and TRUNCATE are rejected.

## Security boundaries
This is a storage/integrity adapter, not a truth detector. Hash validity proves byte identity, not accuracy or sufficiency. Only UTF-8 plain text is accepted; HTML, scripts, binary files, arbitrary URLs, and user-controlled storage paths are excluded. Source references are opaque bounded identifiers, not URLs. Do not store secrets, tokens, or unnecessary personal data. Workers and browsers receive no DB credentials or direct artifact reads. Runtime DB role should have SELECT/INSERT only.

No application-level encryption-at-rest, retention/deletion policy, malware scanning, or independent source authenticity is provided.

## Validation
Unit tests cover digest derivation, actor binding, audited-digest membership, quotas, invalid/oversized input. A disposable PostgreSQL integration test checks persistence, scoped reads, mismatch rejection, and append-only protections. CI must pass on the exact branch head before this phase is marked validated.

## Explicitly not done
No production migration, production DB access, deployment, merge, worker dispatch, automatic retry, or mission resume. No live Android or Virtual Master control.
