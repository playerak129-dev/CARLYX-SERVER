# Phase 2 — Android Agent Gateway

Status: pairing, device authentication, heartbeat, and a read-only diagnostics command queue are implemented in the development branch. CI has built the debug APK. A live pairing/command/result round-trip on a real Android device and inside the intended Virtual Master guest has not yet been verified.

## Scope

This phase establishes authenticated device identity and a narrow command protocol. It does not provide general Android automation and does not control Virtual Master.

## Pairing lifecycle

1. The operator opens CARLYX Web and creates a pairing challenge from the Integrations page.
2. The dashboard request is authenticated by the signed HttpOnly browser session, not by exposing the operator API token to JavaScript.
3. The server returns a high-entropy one-time code. The database stores only its SHA-256 digest, expiry, requested device label, and consumed timestamp.
4. The operator enters the code in the Android companion, which submits it and device metadata over HTTPS.
5. The server atomically consumes the challenge and issues a random device bearer token. Only its SHA-256 digest is persisted; the raw token is returned once.
6. The operator can revoke a device from the dashboard. Revocation is checked on every authenticated agent request.

Pairing challenges expire after five minutes and are single-use. Device tokens are random, revocable, and never returned by list endpoints.

## Authentication boundaries

- Browser operator routes under `/ui/*` require a signed HttpOnly session cookie and same-origin validation for mutations.
- `POST /v1/agents/pair` is authenticated by the one-time pairing code.
- Heartbeat, command polling, and command-result routes use the device-specific bearer token, verify that the token belongs to the device ID in the URL, and enforce the relevant scope.
- Trusted-client operator routes under `/v1/agents/*` use the server-side `API_TOKEN`.
- The operator API token is never embedded in the Android APK or browser JavaScript.

## Agent protocol

- `POST /v1/agents/pair`: exchange one-time code for device credentials.
- `POST /v1/agents/:id/heartbeat`: update last-seen time and agent version.
- `GET /v1/agents/:id/commands`: poll one queued, unexpired command.
- `POST /v1/agents/:id/commands/:commandId/result`: submit a bounded result.
- `POST /ui/agents/:id/diagnostics`: operator-session-protected enqueue of a read-only device diagnostic.
- `GET /ui/agent-commands`: operator-session-protected recent command status.
- `POST /ui/agents/pairing-challenges`: browser-session-protected challenge creation.
- `GET /ui/agents`: browser-session-protected device inventory.
- `POST /ui/agents/:id/revoke`: browser-session-protected device revocation.

The Android companion polls while the app is foregrounded and reports model, Android version, agent version, battery percentage, and foreground state. WorkManager sends only a low-frequency best-effort heartbeat in the background; it does not execute commands in the background. Commands expire after two minutes; result payloads are limited to 8 KB.

## Security invariants

- HTTPS is required in production; Android certificate validation remains enabled.
- Pairing codes are one-time, short-lived, and stored as digests.
- Device credentials are independently revocable and stored encrypted at rest using Android Keystore.
- Agent identity is derived from the validated credential, never from request-body claims.
- Device metadata and command payloads are untrusted input and strictly schema-validated.
- No arbitrary shell, script, accessibility, input injection, or Virtual Master control is exposed.
- Only the allowlisted read-only `device_diagnostics` command can be queued.
- Production Neon is not used for development migrations or tests.

## Exit criteria

- Pairing challenge is single-use and expires.
- Raw device token is returned once; database contains only its digest.
- Heartbeat rejects invalid and revoked credentials.
- Device listing never reveals token digests or secrets.
- Revocation takes effect on the next request.
- CI covers server type-check/tests and Android APK compilation.
- A live Android pairing, heartbeat, diagnostics poll, and result round-trip are verified on the target device.
- The development database migration is applied and verified.
- The Virtual Master guest lifecycle and background behavior are separately validated before relying on them.

## Explicit non-goals

This phase does not enable remote control of arbitrary apps, screen scraping, accessibility automation, arbitrary shell commands, file browsing, or Virtual Master operation. Any future capability requires a separate threat model, least-privilege scope, explicit user approval, and independent verification.
