# CARLYX CORE — Phase 2 Security Review

Status: implementation prepared on `phase-2/core-security`; CI validation pending.

## Scope

This phase hardens the credential boundary for Android-agent routes. It does not add new device capabilities, change mission execution behavior, or connect the planner to execution.

## Changes

- Device-token exemptions are now limited to exact heartbeat, command-poll, and command-result route shapes.
- Device identifiers must be canonical RFC 4122 UUIDs before a route can use device credentials.
- Command-result identifiers must also be canonical UUIDs.
- Pairing codes and device bearer tokens must match the exact 43-character base64url format produced by 32 random bytes.
- Malformed credentials are rejected before database access.
- Tests cover malformed identifiers, encoded path suffixes, trailing slashes, unrelated routes, and malformed credential inputs.

## Security properties retained

- Pairing challenges and device tokens are stored as SHA-256 digests, not plaintext.
- Pairing challenges are single-use and expire after five minutes.
- Device credentials are revocable and scopes are checked by the route handlers.
- Android commands remain limited to read-only diagnostics.
- The mission planner cannot grant approvals or execute actions.
- Execution remains gated by deterministic allowlists, exact action digests, approval expiry, checkpoints, and independent verification.

## Known limitations — not production-ready

- Operator authentication is a single shared API bearer token; this is not multi-user identity or per-user mission ownership.
- The in-memory per-IP rate limiter is process-local and resets on restart; it is not distributed.
- The UI session remains a prototype shared-secret session, not a complete account system.
- Approval records identify the actor as the shared API-token holder, not a distinct authenticated person.
- Android pairing and command transport have not been verified end-to-end on a live device.
- Virtual Master control remains unverified and is not enabled by this phase.
- No live provider inference, production deployment, database migration, or production database access is included.

## Validation

CI must pass on this branch before this phase is considered complete. No merge or deployment is authorized by this review.
