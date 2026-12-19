# CARLYX CORE SERVER

Provider-neutral mission orchestration backend and Web workspace for CARLYX AI VM.

**Current development priority:** validate the Web workspace and core mission workflows first. Android pairing and the read-only diagnostics queue are implemented in the development branch, but a live device round-trip remains to be verified. Virtual Master control and general autonomous execution remain disabled.

## Stack

- Node.js 20+
- TypeScript
- Fastify
- PostgreSQL / Neon
- Native Android companion (Java / WorkManager)
- OpenAI-compatible planner adapter (planning only)

## Local setup

```bash
npm install
cp .env.example .env
# Configure the development DATABASE_URL, API_TOKEN, and PROTOTYPE_ACCESS_KEY.
npm run dev
```

Never place production credentials in local test files or commit them. Use a restricted Neon development branch and a least-privilege database role.

## Verification

```bash
npm run typecheck
node --check web/app.js
npm test
```

GitHub Actions runs the configured backend, browser-script, and Android build checks for their applicable branches and pull requests. A green CI run proves the tested build and unit checks passed; it does not prove the live Render deployment, Neon configuration, Android pairing, or Virtual Master behavior.

## Implemented

- PostgreSQL connection pool with TLS verification and bounded pool configuration.
- Mission persistence, transactional state transitions, audit events, optimistic version checks, and execution checkpoints.
- Bearer-protected single-operator mission API.
- Signed HttpOnly Web operator session with same-origin checks for mutations.
- Responsive Web workspace with server-backed mission records and local draft import/export.
- Planning-only OpenAI-compatible provider adapter with optional configured fallback.
- Strict planner output validation; planner responses explicitly state that execution has not started.
- Deny-by-default action policy, exact action-digest approvals, expiry, and single-use approval consumption.
- Android one-time pairing, device-specific token digests, revocation, heartbeat, and a bounded read-only diagnostics queue.
- Debug Android APK build in CI.

## Runtime configuration

- `DATABASE_URL`: Neon PostgreSQL connection string for the development database.
- `API_TOKEN`: long random secret for operator `/v1/*` API routes.
- `PROTOTYPE_ACCESS_KEY`: long random secret for the Web prototype login.
- `OPERATOR_ID`: stable UUID for the single configured Web operator; required for signed operator identity and reconciliation audit writes.
- `DB_POOL_MAX`: optional pool size from 1 to 20 (default 5).
- `PLANNER_API_BASE_URL`, `PLANNER_API_KEY`, `PLANNER_MODEL`: optional primary OpenAI-compatible planning provider.
- `PLANNER_FALLBACK_API_BASE_URL`, `PLANNER_FALLBACK_API_KEY`, `PLANNER_FALLBACK_MODEL`: optional secondary planning provider.

The browser does not receive server API tokens or model keys. Provider quotas and free tiers are not guaranteed.

## Authentication boundaries

- Operator API routes use `API_TOKEN`.
- The Web dashboard uses a signed HttpOnly browser session bound to the server-configured `OPERATOR_ID`.
- The reconciliation audit endpoint derives its actor ID from that verified session; clients cannot submit an actor ID, decision ID, or decision timestamp.
- Android pairing uses a one-time code.
- Paired Android devices use their own revocable device token and scoped endpoints.

See [API contract](docs/API_CONTRACT.md) and [Android gateway](docs/ANDROID_AGENT_GATEWAY.md).

## Current limitations

This is not yet a fully autonomous production agent. The Web operator identity is single-operator and deployment-configured, not a multi-user account system. Per-user mission ownership, distributed rate limiting, mission-level budgets, durable worker leases, production credential rotation, and complete independent verification integrations remain outstanding. The Android companion's live pairing and diagnostics round-trip still require device testing. The current Android agent does not launch other apps, inject input, access personal files, execute shell commands, or control Virtual Master.

Virtual Master guest control remains fail-closed. Phase 4 reviewed the public product material and current Android gateway, found no published third-party guest-control contract, and recorded a no-go decision for guest automation. A normal, user-approved host-app launch may be tested separately, but opening the host app is not proof that a guest has booted. See [Phase 4 feasibility audit](docs/PHASE_4_VIRTUAL_MASTER_FEASIBILITY.md). Do not enable external side effects based only on a successful build or planner response.

## AI runtime decision

The selected direction is an isolated Python service using Hugging Face `smolagents` with `ToolCallingAgent`. This is an architecture decision only; the runtime is not installed or connected yet. CARLYX CORE remains authoritative for permissions, approvals, budgets, execution, checkpoints, audit, and verification.

See [smolagents integration plan](docs/SMOLAGENTS_INTEGRATION_PLAN.md) and [open-source reuse audit](docs/OPEN_SOURCE_REUSE_AUDIT.md).

## Evidence retention

Phase 3M adds a proposal for immutable, digest-bound UTF-8 evidence artifacts. It is not applied to a production database. The store is internal to Core; workers and browsers receive no database credentials or direct artifact reads.

## Deployment safety

Do not point development migrations or tests at the production Neon branch. Do not deploy, merge draft pull requests, add paid resources, or enable production execution without explicit authorization and a separate staging validation.
