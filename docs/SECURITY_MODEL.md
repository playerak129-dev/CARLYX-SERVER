# CARLYX CORE — Security Model

## Trust boundaries
- User goals, imported files, web pages, app content, and model outputs are untrusted input.
- The planner may propose a draft; it cannot grant permissions or execute actions.
- Server-side API authentication, deterministic policy, approvals, and adapter checks control execution.
- Android agents are untrusted remote clients and must receive scoped, revocable credentials.

## Implemented controls
- A shared bearer token protects every `/v1/*` route. This is a single-operator MVP, not multi-user identity or per-user ownership.
- Bearer comparison uses constant-time comparison after checking equal byte lengths.
- Request bodies are bounded; route schemas reject unexpected fields and constrain payload sizes.
- A process-local limit of 60 requests per IP per minute applies to `/v1/*`. It is not shared across instances and is not a substitute for edge-level or distributed rate limiting.
- Approval expiry defaults to five minutes and cannot exceed fifteen minutes. The database now rejects approvals without an expiry; legacy non-expiring approvals are invalidated by migration 003.
- Approval consumption is single-use and tied to the exact action digest.
- Mission transitions use optimistic version checks and write audit events in the same database transaction.
- The planner endpoint only returns a draft and explicitly reports `executionStarted: false`.
- Virtual Master execution remains fail-closed.

## Required before production autonomy
- Per-user/device identity, ownership checks, short-lived agent credentials, secure pairing, revocation, and scoped capabilities.
- Distributed rate limiting, request idempotency, and abuse controls.
- Durable execution leases, recovery/reconciliation for uncertain side effects, and mission-level budgets.
- Append-only audit protections, retention policy, alerting, and operational kill switch.
- Independent verification for every enabled side effect.
- A documented and permitted Virtual Master control channel, or a supported alternative execution target.

## Protected operations
Explicit approval is required before third-party messages, publication or deletion, purchases or transfers, credential/security changes, powerful Android permissions, and disclosure of private data outside the trusted environment.

## Secret handling
Never commit database credentials, API tokens, or model keys. Configure them in the hosting provider's secret manager. Never expose server-side secrets to an Android guest or planner output.

## Database rules
- Parameterize every query.
- Use transactions for mission state changes and corresponding audit events.
- Use optimistic concurrency through the mission version.
- Use a least-privilege database role and keep production data isolated from development.
- Migrations must be reviewed and applied to the development branch before production.
