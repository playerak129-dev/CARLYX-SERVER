# CARLYX-SERVER — Phase 3 Final Engineering Audit

Date: 2026-12-19  
Branch: `phase-3/final-audit-hardening`

## Executive result

The Phase 3 hybrid-execution foundation has been consolidated through work package 3O and received a final hardening pass. This is a **prototype engineering completion**, not production acceptance and not evidence of a live worker round-trip.

The work remains unmerged in a draft pull request. No production database migration, deployment, paid provider, external side effect, or production credential was used.

## Delivered foundations

- Versioned worker command/result protocol with strict envelope, identity, scope, expiry, and size validation.
- Deterministic worker registry and Core-side dispatch preparation.
- Read-only Browser Worker prototype with host allowlist, HTTPS-only navigation, DNS destination checks, bounded extraction, disabled JavaScript/downloads/service workers, and disposable browser context.
- HTTPS worker transport with redirect blocking, exact Core-provisioned endpoint host allowlist, bounded streaming response reads, strict result identity checks, and no automatic retry after uncertain outcomes.
- Durable PostgreSQL command ledger and read-only recovery candidate scan.
- Conservative recovery evaluator that never re-dispatches ambiguous work.
- Operator reconciliation contract and append-only PostgreSQL audit.
- Operator-session identity binding for reconciliation requests.
- Evidence digest verification, immutable evidence storage, provenance verification, and provenance-gated durable one-time approval issuance.
- Disposable PostgreSQL integration tests for audit, evidence, approval, and provenance composition.

## Final hardening completed

1. Unified canonical JSON hashing for worker payload idempotency. Nested object key insertion order no longer changes the digest.
2. Aligned the protocol idempotency-key limit with the PostgreSQL column limit (128 characters).
3. Rejected unknown nested fields in worker evidence envelopes.
4. Replaced unbounded response buffering with a streaming read capped at 8 KiB; malformed lengths and invalid UTF-8 are rejected.
5. Required worker transport endpoint hostnames to be explicitly allowlisted by Core-owned configuration.
6. Corrected trailing-dot hostname normalization and added regression coverage.
7. Tightened Browser Worker command scope and parameter validation.
8. Changed the Browser Worker container to run as the Playwright non-root `pwuser`.
9. Added regression tests for canonical digests, payload bounds, nested evidence, transport response limits, endpoint allowlists, and browser policy.

## Explicit limitations and production gates

- Browser Worker is code-only and is not deployed or connected to Core.
- Application-level DNS and request checks do not replace network-level egress isolation. A production container must deny loopback, private, link-local, reserved, multicast, and cloud metadata destinations for IPv4 and IPv6.
- Browser Worker has not completed a live command/result round-trip.
- Android gateway pairing and command/result round-trip have not been verified on the physical Android device. The current gateway remains diagnostics-only.
- Virtual Master control remains unverified and fail-closed; no undocumented API or intent is assumed.
- Dispatcher preparation, registry, transport, and persistence are not yet wired into one live end-to-end execution route.
- No live model provider key or inference connection is configured.
- PostgreSQL schema files are proposals only; no Neon/production migration has been applied.
- Operator UI session is a prototype shared-secret mechanism, not full multi-user authentication or tenant isolation.
- No worker token rotation/revocation service, per-worker signing, production rate limiting, or deployment-level observability has been validated.
- Publishing, messaging, purchases, deletion, account-security changes, arbitrary shell, and personal-file access remain disabled.

## Acceptance boundary

Phase 3 is considered complete as a **code and test foundation**. It is not considered production-ready or fully operational until:
1. staging network isolation and non-root container behavior are verified;
2. Browser Worker live round-trip is demonstrated;
3. Android pairing, diagnostics polling, result submission, and revocation are demonstrated on the target device;
4. Core dispatcher, durable ledger, transport, result verification, and mission checkpoint flow are wired and tested end to end;
5. schema proposals are reviewed and migrated only after explicit approval and backups.

## Next phase

Phase 4 may investigate Virtual Master only through a documented, permitted control channel. No live VM control should be promised until verified. Phase 5 autonomy must continue to keep policy, approvals, budget, checkpoints, audit, and recovery inside Core; planner/worker outputs remain untrusted proposals or evidence.
