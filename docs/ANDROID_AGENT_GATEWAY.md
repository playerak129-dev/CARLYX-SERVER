# Phase 2 — Android Agent Gateway

Status: read-only diagnostics protocol implemented in the development branch; automated CI validation and a live Android pairing/command round-trip remain required.

## Scope

Phase 2 establishes authenticated device identity and a narrow control-plane protocol. It does not yet execute arbitrary Android actions or control Virtual Master.

## Pairing lifecycle

1. The operator opens Integrations in CARLYX Web and creates a short-lived pairing challenge using the authenticated HttpOnly browser session.
2. The server returns a high-entropy one-time code. The database stores only its SHA-256 digest, expiry, requested device label, and consumed timestamp.
3. The operator enters the displayed code into the Android companion, which submits the code and device metadata over HTTPS.
4. The server atomically consumes the challenge and issues a random device bearer token. Only its SHA-256 digest is persisted; the raw token is returned once.
5. The operator can revoke a device. Revocation is checked on every authenticated agent request.

Pairing challenges expire after five minutes and are single-use. Device tokens are random, revocable, and never logged or returned by list endpoints.

## Agent protocol implemented in Phase 2

- `POST /v1/agents/pair`: exchange one-time code for device credentials.
- `POST /v1/agents/:id/heartbeat`: update last-seen time and agent version using the device-specific bearer token.
- `GET /v1/agents/:id/commands`: poll one queued, unexpired command using the device-specific bearer token and `commands:poll` scope.
- `POST /v1/agents/:id/commands/:commandId/result`: submit a bounded result using the device-specific bearer token and `commands:result` scope.
- `POST /ui/agents/:id/diagnostics`: operator-session-protected enqueue of a read-only device diagnostic.
- `GET /ui/agent-commands`: operator-session-protected recent command status.
- `POST /ui/agents/pairing-challenges`: browser-session-protected challenge creation from the Integrations page.
- `GET /ui/agents`: browser-session-protected device inventory without secrets.
- `POST /ui/agents/:id/revoke`: browser-session-protected device revocation.
- The lower-level `/v1/agents/*` endpoints remain protected by the server API bearer token for trusted clients.

All agent endpoints use a device-specific bearer token, separate from the operator API token. The server stores only token digests and rejects revoked devices. Phase 3 adds a strict command allowlist containing only `device_diagnostics`. The Android companion polls while the app is foregrounded, reports model, Android version, agent version, battery percentage, and foreground state, and returns the result. The command cannot launch apps, read personal files, inject input, execute shell commands, or control Virtual Master. Commands expire after two minutes; result payloads are limited to 8 KB.

## Security invariants

- HTTPS is required in production.
- Pairing codes are one-time, short-lived, and stored as digests.
- Device credentials are independently revocable.
- Agent identity is derived from the validated credential, never from request-body claims.
- Device metadata and command payloads are untrusted input and strictly schema-validated.
- No arbitrary shell, script, accessibility, input injection, or Virtual Master control is exposed in this phase.
- Only the explicitly allowlisted read-only `device_diagnostics` command can be queued; unknown command types are rejected by the database constraint and Android client.
- Operator-only endpoints remain protected by the existing API token.
- The production Neon branch is not used for migrations or tests; development branch only.

## Exit criteria

- Pairing challenge is single-use and expires.
- Raw device token is returned once; database contains only its digest.
- Heartbeat rejects invalid and revoked credentials.
- Device listing never reveals token digests or secrets.
- Revocation takes effect on the next request.
- CI covers server type-check/tests, command queue claim/completion unit tests, and Android APK compilation.\n- A live Android pairing and diagnostics round-trip must be verified before enabling broader device actions.
- Development database migration is applied and verified.
