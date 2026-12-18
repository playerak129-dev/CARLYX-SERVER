# CARLYX CORE SERVER

Provider-neutral mission orchestration backend for CARLYX AI VM.\n\n**Development priority:** complete and validate the Web application first. The Android APK and device-control integration are deferred until the Web experience is stable and its core workflows are verified.

## Stack
- Node.js 20+
- TypeScript
- Fastify
- PostgreSQL / Neon
- Provider-neutral environment adapter contract

## Local setup
```bash
npm install
cp .env.example .env
# Configure DATABASE_URL and API_TOKEN in .env
npm run dev
```

## Verification
```bash
npm run typecheck
npm test
npm start
```

GitHub Actions type-checks, builds, and runs unit tests on pushes and pull requests to main.

## Implemented
- PostgreSQL pool with TLS verification, bounded pool configuration, and readiness probe.
- PostgreSQL mission repository with transactional creation, status transitions, audit events, optimistic version checks, steps, and approval consumption.
- Mission API protected by a bearer token.
- Mission creation, listing, retrieval, event history, explicit approval recording, and state transition routes.\n- Protected single-operator Web session with an HttpOnly, Secure, SameSite cookie and server-side access-key verification.\n- Persistent Web dashboard API backed by Neon; mission priority, deadline, and constraints stored in the existing JSONB metadata column.\n- Web dashboard loads and writes missions through authenticated same-origin endpoints; API credentials never enter browser code.
- Constant-time bearer token comparison.\n- Per-process in-memory rate limiting for `/v1/*` (60 requests per IP per minute; not distributed).\n- Short-lived approval expiry: five-minute default, fifteen-minute maximum.
- Persistent execution checkpoint schema and PostgreSQL checkpoint store.
- Single-use PostgreSQL approval gate.
- Provider-neutral planner, policy, verifier, checkpoint, and runner contracts.
- Deny-by-default action allowlist; unknown commands are blocked.
- Runner requires exact-digest approval for allowlisted reversible actions and independent verification before marking success.
- Virtual Master adapter registered but intentionally fail-closed pending a verified agent/control channel.
- Unit tests for transitions, repository service policy, adapter behavior, execution policy, runner behavior, and database configuration.

## Runtime configuration
- `DATABASE_URL`: Neon PostgreSQL connection string; required for mission API.
- `API_TOKEN`: long random bearer token; required for all /v1 API routes.
- `DB_POOL_MAX`: optional integer from 1 to 20; defaults to 5.
- `PLANNER_API_BASE_URL`, `PLANNER_API_KEY`, `PLANNER_MODEL`: primary OpenAI-compatible planning provider. Optional `PLANNER_PROVIDER_ID` labels it in planner responses (defaults to `primary`).
- `PLANNER_FALLBACK_API_BASE_URL`, `PLANNER_FALLBACK_API_KEY`, `PLANNER_FALLBACK_MODEL`: optional secondary provider, tried automatically if the primary provider fails. Optional `PLANNER_FALLBACK_PROVIDER_ID` labels it in responses (defaults to `fallback`). Groq supports the OpenAI-compatible endpoint `https://api.groq.com/openai/v1`; its published Free plan has request/token limits and does not require upgrading to the paid Developer tier. Example free-plan model: `openai/gpt-oss-20b`. Gemini AI Studio is also compatible at `https://generativelanguage.googleapis.com/v1beta/openai`, but free-tier API eligibility varies by project and may return HTTP 403. Store any API key only in the hosting provider's secret manager.
- Provider fallback applies only to planning requests. It does not execute actions, bypass approval gates, or guarantee a free quota.
- `HOST`, `PORT`, `LOG_LEVEL`: standard server settings.

Never commit credentials. Configure production values through the hosting provider's secret manager.

## API
- `GET /health`: liveness.
- `GET /health/ready`: database readiness.
- `GET /v1/adapters`: registered adapter availability.
- `POST /v1/missions`: create a mission.
- `GET /v1/missions`: list missions.
- `GET /v1/missions/:id`: retrieve a mission.
- `GET /v1/missions/:id/events`: audit history.
- `POST /v1/missions/:id/approvals`: record an explicit action approval.
- `POST /v1/missions/:id/transitions`: apply a validated lifecycle transition.

See [API contract](docs/API_CONTRACT.md), [security model](docs/SECURITY_MODEL.md), [execution engine](docs/EXECUTION_ENGINE.md), and [Virtual Master integration plan](docs/VIRTUAL_MASTER_INTEGRATION_PLAN.md).

## Explicit non-goals / current limitations
The Web prototype now persists mission records in the Neon development branch. The single-operator access key is a temporary prototype gate, not multi-user authentication.\n\nThis is not yet a fully autonomous production agent. The engine contracts and runner are implemented, but a configured production planner provider, authenticated Android companion agent, real independent action verifier, mission-level budgets, distributed rate limiting, multi-user identity/ownership, credential rotation workflow, and deployment configuration remain outstanding. The current API token model is single-operator only. Virtual Master is not executable until its control channel is verified. No Android guest is controlled by this server today.


## Open-source reuse strategy

See [docs/OPEN_SOURCE_REUSE_AUDIT.md](docs/OPEN_SOURCE_REUSE_AUDIT.md) for the reviewed open-source components, license notes, and staged adoption plan. CARLYX retains ownership of mission permissions, approvals, checkpoints, verification, and audit controls.
