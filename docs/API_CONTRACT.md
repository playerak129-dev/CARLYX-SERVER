# CARLYX CORE — HTTP API Contract (Draft)

Version: v1. This document defines the intended API surface; endpoints are not yet implemented.

## Rules
- All endpoints except `/health` require authenticated owner credentials.
- Requests and responses use JSON and UTF-8.
- Enforce request-size limits, schema validation, rate limits, and per-owner authorization.
- Never accept a client-supplied mission owner, approval state, or privileged execution permission.
- Use opaque UUIDs and never expose database credentials or internal provider secrets.
- Return stable error codes; do not return stack traces to clients.

## Endpoints

### `POST /api/v1/missions`
Create a mission from `{ "goal": "..." }`. The server normalizes and validates the goal, sets the initial state to `created`, assigns the authenticated owner, and writes the initial audit event in the same transaction.

### `GET /api/v1/missions?status=&limit=&cursor=`
Return only missions owned by the authenticated user. Enforce a bounded page size (default 20, maximum 100) and stable cursor pagination.

### `GET /api/v1/missions/:missionId`
Return one mission, its steps, current version, and safe summary fields. Never return secrets or raw credentials stored in metadata.

### `GET /api/v1/missions/:missionId/events?limit=`
Return a bounded, chronological audit history for an owned mission.

### `POST /api/v1/missions/:missionId/approvals`
Create an approval decision for a specific action digest. Require an explicit authenticated user action; record the actor, decision, expiry, and digest. Approval is not transferable to a changed action.

### `POST /api/v1/missions/:missionId/transitions`
Accept `{ "toStatus": "...", "expectedVersion": 3, "reason": "...", "actionDigest": "..." }`. The server validates the state transition, checks ownership, and uses optimistic concurrency. Moving a protected mission to `running` must atomically verify and consume an unexpired approval for the exact digest while updating mission state and appending the audit event.

## Error model
- `400 VALIDATION_ERROR`: malformed or invalid input.
- `401 UNAUTHENTICATED`: no valid identity.
- `403 FORBIDDEN`: caller lacks ownership or permission.
- `404 NOT_FOUND`: mission does not exist or is not visible to caller.
- `409 STATE_CONFLICT`: invalid transition, stale version, or approval conflict.
- `429 RATE_LIMITED`: caller exceeded configured limits.
- `503 DEPENDENCY_UNAVAILABLE`: database or required dependency unavailable.

## Not in v1
Mission execution tools, LLM prompt endpoints, Android device control, arbitrary shell access, and public agent registration are deliberately excluded until authentication, policy enforcement, audit logging, and credential rotation are implemented.