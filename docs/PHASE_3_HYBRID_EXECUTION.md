# Phase 3 — Hybrid Execution Foundation

Status: architecture and implementation boundary; no live external execution enabled.

## Objective

Establish one server-controlled execution model that can route a mission action to either:
- a remote browser worker for web tasks; or
- a paired Android agent for device-local tasks.

The Core API remains the sole policy authority. Workers are untrusted execution endpoints, not planners and not permission authorities.

## Current baseline

- The adapter registry and `EnvironmentAdapter` contract already exist.
- The mission runner checks adapter availability, validates the canonical action digest, applies the server allowlist, consumes exact-action approvals, writes checkpoints, and requires independent verification.
- The Android gateway currently supports pairing, heartbeat, polling, result submission, and a read-only `device_diagnostics` command only.
- The Virtual Master adapter deliberately reports `needs_agent` and rejects execution. No verified Virtual Master control channel exists.
- No browser worker is currently connected. No real Android or browser task should be described as working until a live round-trip is demonstrated.

## Target topology

```
CARLYX Web / API
      |
      v
Mission Core (policy, approval, budget, checkpoint, audit)
      |
      v
Execution Dispatcher
      |-----------------------------|
      v                             v
Browser Worker                 Android Agent
(isolated browser)             (paired Android app)
      |                             |
      v                             v
Web session / pages            Android device
      |                             |
      |--------- evidence ----------|
                    |
                    v
             Core Verifier
```

The dispatcher selects a target only from server-owned mission metadata and the registered adapter inventory. A model-proposed target is a suggestion, never authority.

## Trust boundaries and invariants

1. Core owns identity, mission state, permissions, approval consumption, rate limits, budgets, idempotency, checkpoints, and audit events.
2. Workers receive only one bounded action envelope at a time. They never receive database credentials, operator API tokens, model-provider keys, or another worker's credentials.
3. A worker cannot add capabilities, change risk classification, approve an action, or mark a mission successful.
4. Every action is checked against a server-side command/parameter allowlist immediately before dispatch.
5. Approval is bound to the canonical digest of the exact action and expires; changed parameters require a new approval.
6. Worker acceptance or an HTTP 2xx response is not proof of completion. Core requires independent evidence.
7. Commands are short-lived, idempotent, scoped to one registered worker, and rejected after expiry or revocation.
8. Unknown, ambiguous, stale, or unverifiable outcomes fail closed. An unresolved `running` checkpoint is reconciled, never blindly replayed.
9. Browser and Android environments are isolated from each other. A browser worker cannot read Android files; an Android agent cannot inherit browser cookies.
10. User-visible actions that publish, send, purchase, delete, or alter account settings remain disabled until a separate risk policy and explicit confirmation flow are implemented.

## Worker protocol — proposed v1 envelope

Core-to-worker command:
- `protocolVersion`: fixed protocol version.
- `commandId`: server-generated UUID.
- `workerId`: registered worker UUID.
- `missionId` and `actionId`: server-owned identifiers.
- `actionDigest`: server-computed SHA-256 digest.
- `idempotencyKey`: server-generated stable key.
- `command` and `parameters`: strict allowlisted payload.
- `issuedAt` and `expiresAt`: bounded validity window.
- `requiredScopes`: server-derived minimum scopes.

Worker result:
- `commandId`, `workerId`, `actionDigest`.
- `status`: accepted, completed, failed, or needs_user.
- `startedAt`, `finishedAt`, and bounded duration.
- `evidence`: typed, bounded references or hashes; no arbitrary executable content.
- `errorCode`: stable machine-readable code; never raw secrets or stack traces.

The Core rejects mismatched worker identity, command ID, digest, protocol version, expired commands, oversized payloads, duplicate results, and unsupported statuses.

## Browser Worker boundary

The first browser worker must run in a disposable, isolated browser context:
- no host filesystem access;
- no arbitrary shell or code execution;
- no access to Core database or environment secrets;
- allowlisted navigation only, HTTPS by default;
- explicit domain policy and redirect re-validation;
- download handling disabled by default;
- no automatic form submission, posting, purchases, account changes, or destructive actions;
- cookies and session state isolated per mission and destroyed on expiry/revocation;
- screenshots and page metadata are evidence, not proof by themselves.

Initial safe scope: health check, navigate to an approved URL, inspect page title/URL, and capture a bounded screenshot for review. Read-only actions only until a separate approval and verification design is accepted.

## Android Agent boundary

The first Android worker remains the existing paired companion:
- foreground polling only for commands;
- background work limited to low-frequency heartbeat;
- read-only device diagnostics as the only currently supported command;
- no shell, arbitrary app launching, accessibility injection, personal-file browsing, screen scraping, or hidden background control;
- device token stored using Android Keystore and revocable server-side.

Any future app launch, UI automation, screenshot, or input capability requires a distinct scope, threat model, user-visible permission, explicit approval, and device-side implementation tests.

## Virtual Master decision

Virtual Master is not assumed to expose a supported remote-control API. Phase 3 must not invent undocumented intents, use hidden endpoints, bypass Android isolation, or claim VM control. It may be considered only after a documented and permitted control channel is identified and verified on the target device. Until then it remains unavailable and fail-closed.

## Delivery sequence

### 3A — Contracts and routing
- Define a versioned worker command/result contract.
- Add server-side worker identity and capability registry.
- Add deterministic target selection with no model authority.
- Add contract tests for invalid identity, expired commands, replay, oversized payloads, and digest mismatch.

### 3B — Browser worker sandbox
- Build a separate worker service with no Core secrets.
- Implement read-only navigation and page inspection.
- Add domain allowlists, redirect checks, timeouts, per-mission isolation, and evidence capture.
- Demonstrate a live command/result round-trip in a non-production environment.

### 3C — Android agent validation
- Build and install the companion on the actual Android device.
- Verify pairing, heartbeat, diagnostics poll, and result round-trip.
- Confirm revocation blocks the next request.
- Test foreground/background behavior and battery/network failure recovery.

### 3D — Unified orchestration
- Route read-only browser and Android diagnostics actions through the same Core runner.
- Verify checkpoints, duplicate prevention, worker restart recovery, and evidence validation.
- Keep all external side effects disabled.

## Acceptance criteria

- Core rejects every malformed, expired, replayed, unauthorized, or digest-mismatched worker message.
- Browser worker cannot access Core secrets or host resources.
- Android agent remains restricted to the implemented allowlist.
- Target selection is deterministic and server-controlled.
- A real browser round-trip and a real Android diagnostics round-trip are separately evidenced.
- Worker loss, timeout, revocation, and ambiguous completion never produce a false success.
- All automated tests and CI checks pass.
- No production deployment, production database migration, spending, or PR merge is part of this phase.

## Explicit non-goals

- General-purpose remote desktop.
- Unrestricted browser or Android automation.
- Arbitrary shell or code execution.
- Uploading or reading personal files.
- Publishing content, sending messages, making purchases, deleting data, or changing account security settings.
- Virtual Master control before its supported control channel is verified.
