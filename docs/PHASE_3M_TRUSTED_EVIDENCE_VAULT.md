# Phase 3M — Trusted evidence vault

## Objective
Persist the actual bounded evidence bytes used by operator reconciliation. A digest by itself is not proof that the bytes remain available or authentic.

## Implemented in this branch
- PostgreSQL evidence vault stores UTF-8 text only, with SHA-256 digest, byte length, actor, ledger, capture timestamp, optional HTTPS source URL, and server storage timestamp.
- Batch constraints: 1–12 unique artifacts, at most 64 KiB each, at most 256 KiB total.
- Digests are calculated by Core from actual content; caller-supplied digests are not accepted.
- Save requires an existing unresolved ledger row (reserved or accepted) with no result.
- Repeated writes are idempotent only when content and provenance match exactly; conflicting reuse is rejected.
- Evidence is append-only at the database trigger boundary. Retrieval is bound to the immutable confirm_not_executed audit decision and the same operator actor.
- Retrieval re-hashes actual stored bytes and checks stored byte lengths before returning content.
- Source URLs are metadata only: the vault never fetches them, follows redirects, or makes network requests.

## Security boundaries
- This is a Core-side storage primitive, not an HTTP upload/download endpoint and not a worker capability.
- No browser or Android worker receives database credentials or vault access.
- Text-only storage; no arbitrary file uploads, HTML rendering, binary payloads, or automatic URL fetching.
- Database schema is a proposal. CI applies it only inside a random disposable PostgreSQL schema.
- Production retention, encryption-at-rest configuration, backup/restore, key management, privacy classification, and least-privilege grants must be reviewed before deployment.
- Application actor binding assumes the caller is an authenticated Core service. The vault is not a substitute for HTTP authentication or multi-user authorization.
- Evidence is not automatically attached to an audit decision; the caller must save the vault artifacts and use the returned digest set when recording the audit decision.
- Phase 3N wires the vault into resume approval issuance, so callers cannot submit their own verified digest list.

## Explicitly not enabled
No production migration, production database access, deployment, merge, spending, external side effects, worker dispatch, retry, mission resume, or Virtual Master control.
