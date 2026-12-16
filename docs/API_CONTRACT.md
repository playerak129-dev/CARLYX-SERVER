# CARLYX CORE — HTTP API Contract

Version: v1. Status: single-operator MVP.

## Runtime
- `GET /health`: process liveness; does not prove database readiness.
- `GET /health/ready`: checks the configured PostgreSQL connection.
- `GET /`: service metadata.
- `GET /v1/adapters`: adapter availability.

## Authentication and limits
- Every `/v1/*` endpoint requires `Authorization: Bearer <API_TOKEN>`.
- The current token is shared by the single operator. Multi-user identity and per-resource ownership are not implemented.
- An in-memory limit of 60 requests per IP per minute applies per process. It resets on restart and is not distributed across instances.

## Missions
- `POST /v1/missions`: create a mission from a goal.
- `GET /v1/missions`: cursor-paginated mission list; supports status filtering.
- `GET /v1/missions/:id`: retrieve a mission and its steps.
- `GET /v1/missions/:id/events`: retrieve recent mission audit events.
- `POST /v1/missions/:id/transitions`: change status using an expected version; concurrent changes are rejected.

## Approvals
- `POST /v1/missions/:id/approvals`: record an approved or rejected decision for an exact action digest.
- Expiry defaults to five minutes and may be explicitly set only within fifteen minutes from the server's current time.
- Approvals are single-use when consumed by the execution gate. Expired, consumed, rejected, or digest-mismatched approvals cannot authorize execution.

## Planner
- `POST /v1/planner/draft`: authenticated, bounded goal/context input; returns a validated draft only.
- Planner output never starts execution. Response includes `executionStarted: false`.
- Requires `PLANNER_API_BASE_URL`, `PLANNER_API_KEY`, and `PLANNER_MODEL`.

## Error behavior
- `401`: missing or invalid bearer token.
- `429`: process-local rate limit exceeded; includes `Retry-After`.
- `503`: database or planner dependency is not configured/ready.
- `400`: invalid request or approval expiry.
- `404`: mission not found.
- `409`: terminal mission or optimistic-concurrency conflict.

## Known limitations
- No multi-user identity, per-user ownership, Android agent pairing gateway, or public client SDK yet.
- Rate limiting is process-local.
- The Virtual Master adapter is intentionally unavailable until an officially supported, verified control channel exists.
## Android agent gateway (Phase 2)
- `POST /v1/agents/pairing-challenges`: operator-only; creates a five-minute, single-use pairing code. The raw code is returned once.
- `POST /v1/agents/pair`: exchanges the code for a device-specific bearer token. The raw token is returned once; only its SHA-256 digest is stored.
- `GET /v1/agents`: operator-only list of device metadata; never returns credentials or token digests.
- `POST /v1/agents/:id/revoke`: operator-only revocation; takes effect on the next agent request.
- `POST /v1/agents/:id/heartbeat`: device-token authenticated; identity must match the URL device ID.
- Pairing and heartbeat require database persistence. Device credentials are separate from the operator `API_TOKEN`.
- This phase provides identity and heartbeat only. It does not expose arbitrary commands, shell access, accessibility automation, or Virtual Master control.
