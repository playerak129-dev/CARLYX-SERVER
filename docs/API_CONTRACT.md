# CARLYX CORE — HTTP API Contract

Version: v1. Status: initial single-operator API implemented; multi-user ownership is not yet implemented.

## Authentication and runtime
- `/health` and `/health/ready` are public operational endpoints.
- Every `/v1/*` endpoint requires `Authorization: Bearer <API_TOKEN>`.
- The API is disabled when `API_TOKEN` or `DATABASE_URL` is absent (requests receive 401 or 503).
- Configure both values as deployment secrets. Never commit or log them.
- This is a single-operator token model, not a multi-tenant identity system. A per-process in-memory limit of 60 requests per IP per minute is applied to `/v1/*`; it is not shared across instances and is not a substitute for distributed abuse protection. Do not expose the API as a multi-user service until per-user identity, ownership checks, durable rate limiting, and credential rotation are implemented.

## Endpoints

### `GET /v1/adapters`
Returns registered adapter identifiers, environment kinds, and current readiness. Virtual Master currently reports `needs_agent` and rejects execution.

### `GET /health`
Liveness response. Reports whether PostgreSQL persistence is configured, not whether the database is reachable.

### `GET /health/ready`
Checks the PostgreSQL connection and returns 200 only when the database is reachable and configured.

### `POST /v1/missions`
Body: `{ "goal": "..." }`. Creates a mission in `created` state and writes its initial audit event atomically. Goal length: 1–10,000 characters.

### `GET /v1/missions?status=&limit=&cursor=`
Returns a bounded page (1–100, default 25) with stable cursor pagination. Optional status filter.

### `GET /v1/missions/:id`
Returns a mission and its ordered steps.

### `GET /v1/missions/:id/events?limit=`
Returns up to 500 audit events, newest first.

### `POST /v1/missions/:id/approvals`
Body: `{ "actionDigest": "...", "decision": "approved" | "rejected", "expiresAt": "optional ISO-8601" }`. This endpoint records the explicit decision made by the authenticated API-token holder. If `expiresAt` is omitted, the server assigns a five-minute expiry. Explicit expiries must be in the future and no more than 15 minutes ahead. Approval decisions are bound to one exact action digest and can be consumed once.

### `POST /v1/missions/:id/transitions`
Body: `{ "toStatus": "...", "expectedVersion": 3, "reason": "optional", "actionDigest": "required for protected execution" }`. Validates state transitions and optimistic concurrency. A protected transition to `running` consumes an unexpired matching approval in the same database transaction as the status update and audit event.

## Security boundaries and known gaps
- SQL is parameterized; database secrets are not returned by API handlers.
- Mission state updates use optimistic version checks.
- Approval consumption, status change, and audit-event insertion are atomic.
- Multi-user identity/ownership, distributed rate limiting, external executor authorization, and device pairing are not implemented. The current in-memory per-IP limiter applies only within one server process.
- Mission execution tools, LLM prompt endpoints, Android device control, arbitrary shell access, and public agent registration remain excluded.
- Do not enable production traffic until the remaining controls and deployment secrets are configured and reviewed.
