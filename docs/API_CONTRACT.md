# CARLYX CORE — HTTP API Contract

Version: v1. Status: single-operator MVP with a read-only Android diagnostics agent.

## Runtime
- `GET /health`: process liveness; does not prove database readiness.
- `GET /health/ready`: checks the configured PostgreSQL connection.
- `GET /`: CARLYX Web application.
- `GET /app.js`: browser application script.
- `GET /v1/adapters`: adapter availability; requires the operator API token.

## Authentication boundaries

The API has three distinct authentication paths. Do not treat every `/v1/*` route as using the same credential.

| Route family | Authentication |
|---|---|
| General `/v1/*` mission and operator routes | `Authorization: Bearer <API_TOKEN>` |
| `/v1/agents/pair` | One-time pairing code; the code is exchanged for a device token |
| `/v1/agents/:id/heartbeat`, `/commands`, and `/commands/:commandId/result` | Device-specific bearer token, matching device ID, and required scope |
| `/ui/*` operator dashboard routes | Signed HttpOnly browser session cookie; mutating requests must pass the same-origin check |
| `POST /ui/session` | Operator access key; rate-limited login endpoint |

The operator API token and Android device tokens are separate credentials. Device tokens are stored as SHA-256 digests and can be revoked. The browser dashboard does not receive the operator API token.

The current operator model is single-user. It does not provide multi-user identity or per-resource ownership isolation.

## Rate limits
- `/v1/*`: 60 requests per IP per minute, held in process memory. The counter resets on restart and is not shared across instances.
- `POST /ui/session`: 10 failed-or-successful login attempts per IP in a 15-minute in-process window.
- These controls are prototype safeguards, not distributed abuse protection. Reverse-proxy deployments must configure trusted proxy handling deliberately; do not trust arbitrary forwarded headers.

## Missions
- `POST /v1/missions`: create a mission from a goal.
- `GET /v1/missions`: cursor-paginated mission list; supports status filtering.
- `GET /v1/missions/:id`: retrieve a mission and its steps.
- `GET /v1/missions/:id/events`: retrieve recent mission audit events.
- `POST /v1/missions/:id/approvals`: record an approval or rejection for an exact action digest.
- `POST /v1/missions/:id/transitions`: change status using an expected version; concurrent changes are rejected.

Approval expiry defaults to five minutes and cannot exceed fifteen minutes. Approval consumption is single-use and bound to the exact server-computed action digest.

## Planner
- `POST /v1/planner/draft`: authenticated, bounded goal/context input; returns a validated draft only.
- `POST /ui/planner/draft`: same-origin browser-session endpoint for the dashboard.
- Planner output never starts execution. The response explicitly includes `executionStarted: false`.
- The current provider adapter is OpenAI-compatible and uses `PLANNER_API_BASE_URL`, `PLANNER_API_KEY`, and `PLANNER_MODEL`. It is not yet the smolagents runtime.

## Android agent gateway
- `POST /ui/agents/pairing-challenges`: browser-session-protected challenge creation. The raw five-minute, single-use pairing code is returned once.
- `GET /ui/agents`: browser-session-protected device inventory; no credentials or token digests are returned.
- `POST /ui/agents/:id/revoke`: browser-session-protected device revocation.
- `POST /ui/agents/:id/diagnostics`: browser-session-protected enqueue of the read-only diagnostics command.
- `GET /ui/agent-commands`: browser-session-protected recent command status.
- `POST /v1/agents/pair`: exchanges the one-time code for a device-specific bearer token. The raw token is returned once; only its digest is stored.
- `POST /v1/agents/:id/heartbeat`: device-token authenticated; credential identity must match the URL device ID.
- `GET /v1/agents/:id/commands`: device-token authenticated and requires the `commands:poll` scope.
- `POST /v1/agents/:id/commands/:commandId/result`: device-token authenticated and requires the `commands:result` scope.
- `POST /v1/agents/pairing-challenges`, `GET /v1/agents`, and `POST /v1/agents/:id/revoke`: operator API-token routes for trusted clients; the Web dashboard uses the corresponding `/ui/*` session routes.

The Android agent currently supports only `device_diagnostics`. It does not expose arbitrary shell access, input injection, app launching, personal-file access, or Virtual Master control. Pairing, heartbeat, command polling, and result submission still require live device validation.

## Error behavior
- `400`: invalid request or approval expiry.
- `401`: missing/invalid credential or expired browser session.
- `403`: rejected browser origin or insufficient agent scope.
- `404`: mission/device/command not found.
- `409`: terminal mission or optimistic-concurrency conflict.
- `429`: process-local rate limit exceeded; includes `Retry-After`.
- `502`: planner provider failure.
- `503`: database or planner dependency is not configured/ready.

## Known limitations
- No multi-user identity or per-user ownership.
- Rate limiting and login throttling are process-local.
- No distributed worker lease, mission-level budget enforcement, or production credential-rotation workflow.
- Independent verification integrations are incomplete; the runner must remain fail-closed for real external side effects.
- Virtual Master remains unavailable until a documented, permitted, and verified control channel exists.
