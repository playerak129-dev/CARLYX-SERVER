# CARLYX CORE SERVER

Central backend for CARLYX AI VM. The server is designed to remain independent from any Android virtualization provider.

## Stack

- Node.js 20+
- TypeScript
- Fastify
- PostgreSQL / Neon-compatible schema

## Local development

```bash
npm install
cp .env.example .env
npm run dev
``

Health endpoints: `GET /` and `GET /health`.

## Build and verification

```bash
npm run typecheck
npm run build
npm test
npm start
``

GitHub Actions runs type-checking, build, and tests on pushes and pull requests to main.

## Implemented foundation

- Fastify bootstrap with strict TCP port validation and graceful shutdown.
- Typed mission, step, event, and lifecycle contracts.
- Deterministic state-transition policy with approval gating.
- Mission application service with input validation, version checks, and approval lookup.
- Repository interfaces defining the persistence boundary and transactional requirements.
- Initial PostgreSQL migration for missions, steps, audit events, and approvals.
- Security model covering trust boundaries, approvals, Android agent credentials, and database controls.
- Unit tests for lifecycle transition rules.

## Important implementation boundary

The PostgreSQL migration and repository interfaces are committed, but no database has been provisioned or connected. No concrete PostgreSQL repository adapter or HTTP mission routes exist yet. The mission service is therefore not wired into the running Fastify server. Mission data is not yet operationally persistent.

Approval checks must be repeated and consumed atomically inside the database transaction that changes a protected mission to running. The repository contract explicitly requires this; a preliminary approval lookup alone is not sufficient.

## Architecture principles

- The server owns mission state and authorization.
- AI models propose plans and actions; deterministic server policies authorize them.
- Sensitive or irreversible actions require explicit user approval bound to the exact action.
- State transitions and audit events are committed atomically.
- Optimistic concurrency prevents stale workers from overwriting newer mission state.
- Android agents connect through authenticated APIs; the server does not assume undocumented Virtual Master APIs.

## Planned modules

1. PostgreSQL adapter and migrations runner
2. Authenticated mission HTTP API
3. Policy and approval engine
4. Checkpoints, retries, and recovery
5. Provider-neutral AI adapter
6. Android agent gateway
7. Observability and control center

## Security

Never commit credentials, API keys, database URLs, or production secrets. Use environment variables and the hosting provider's secret manager. See [docs/SECURITY_MODEL.md](docs/SECURITY_MODEL.md) and the draft [HTTP API contract](docs/API_CONTRACT.md). The API contract is a specification only; the routes are not implemented yet.


## Environment adapter foundation

The server has a provider-neutral adapter contract and registry. Virtual Master is the first selected environment, represented by an initial fail-closed adapter. It reports that an authenticated CARLYX agent/control channel is still required and rejects execution until that channel is verified. No undocumented Virtual Master API, ADB endpoint, or automation capability is assumed.
