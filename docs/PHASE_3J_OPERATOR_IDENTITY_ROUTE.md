# Phase 3J — Operator identity binding and audit endpoint

## Objective
Connect the Phase 3H audit store to a protected Core route without trusting actor identity, decision IDs, or timestamps supplied by the browser.

## Changes
- Adds HMAC-signed UI session tokens containing the configured operator UUID and expiry.
- Verification checks signature, expiry window, secret strength, UUID format, and equality with the server's configured `OPERATOR_ID`.
- UI login now requires `OPERATOR_ID`; if missing or malformed, login returns `operator_identity_not_configured`.
- Existing UI cookies using the previous expiry-only format become invalid and users must sign in again.
- Adds a same-origin, UI-session-protected POST route for reconciliation audit decisions.
- The route derives `actorId` from the verified session and generates `decisionId` and `decidedAt` on the server.
- The request schema rejects unknown fields, including attempts to supply actor identity, decision ID, or timestamp.
- The route only records an audit decision. It does not change command state, dispatch, retry, approve a new action, or resume a mission.

## Single-operator boundary
This is a stable identity binding for one configured operator, not multi-user authentication. It does not provide account registration, role management, per-user mission ownership, or tenant isolation. Do not expose the route to multiple people until a real account/authorization system is implemented.

## Configuration
Set `OPERATOR_ID` to a stable UUID generated for the deployment, alongside `PROTOTYPE_ACCESS_KEY`. Never accept this UUID from a browser request. The session signature binds the UUID and expiry.

## Database boundary
The audit store requires the Phase 3H schema to have been applied by a separately reviewed migration. The application does not execute migrations. If the tables are absent, the route is not production-ready.

## Not performed
No production identity provider, database migration, deployment, production data access, worker dispatch, retry, mission resume, merge, or spending.
