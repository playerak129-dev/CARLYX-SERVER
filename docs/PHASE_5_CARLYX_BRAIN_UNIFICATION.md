# Phase 5 — CARLYX BRAIN Unification

Status: implementation proposal; review and CI required. This phase is intentionally delivered as one cohesive change set. Its internal work gates are implementation controls, not separate release phases.

## Target architecture

The TypeScript planner in CARLYX CORE is the single operational planning brain. It is already wired to the Fastify UI and API draft routes. The Python/smolagents prototype remains an isolated research reference; it is not a second production brain and is not connected to execution.

`User goal → provider chain → strict TypeScript contract → CORE policy/approval → separately authorized execution`

The planner may interpret, ask questions, and propose ordered steps. It cannot grant permissions, approve its own plan, execute actions, or claim that execution has started. CORE remains the authority for capability allowlists, identity, permissions, approval, budgets, execution, audit, and verification.

## Provider strategy

- Keep one primary OpenAI-compatible provider and one optional fallback.
- Keep model and provider selection in server-side environment configuration; never accept provider URLs, API keys, or model overrides from a user request.
- A missing provider configuration disables AI planning cleanly.
- Provider failure must return a safe planner error. No execution is started.
- Do not log provider credentials or raw secret-bearing headers.
- Reject credentials embedded in provider URLs, disable HTTP redirects, and cap provider response bodies at 64 KB before JSON parsing.
- Live inference remains unverified until an authenticated draft request is deliberately tested against the configured deployment.

Primary configuration: `PLANNER_API_BASE_URL`, `PLANNER_API_KEY`, `PLANNER_MODEL`, optional `PLANNER_PROVIDER_ID`.

Fallback configuration: `PLANNER_FALLBACK_API_BASE_URL`, `PLANNER_FALLBACK_API_KEY`, `PLANNER_FALLBACK_MODEL`, optional `PLANNER_FALLBACK_PROVIDER_ID`.

## Contract and policy

The TypeScript contract is canonical for operational planner output. It rejects unknown fields at the root and nested levels, bounds question and step counts, validates identifiers, rejects duplicate IDs, validates enum and boolean types, and enforces cross-field readiness rules.

Planner input context is sanitized before model handoff: JSON-safe values only, maximum 8 KB serialized size, nesting depth 4, 30 properties per object, 20 entries per array, and 3,000 characters per string. This is a resource and data-shape boundary, not a guarantee that supplied context is trustworthy.

Expensive planner-draft endpoints have a process-local fixed-window limit of 10 requests per minute per authenticated UI operator or API client IP. The limiter is bounded in memory and emits a `Retry-After` header. It is a per-instance abuse guard, not a global quota or billing ceiling; horizontally scaled deployments require a shared limiter for a global limit.

Risk policy:
- `read_only`: no execution approval flag.
- `reversible`: explicit approval required.
- `sensitive`: explicit approval required.
- `irreversible`: explicit approval required.

This is a planner-output validation rule, not an execution authorization. CORE must independently re-check the actual capability and policy at execution time.

## Python prototype boundary

The Phase 1 Python prototype is retained only as a research/reference implementation. Its schema differs from the TypeScript contract; do not connect it directly to production or treat its output as interchangeable. If Python is reconsidered later, it must either adopt the canonical contract with contract tests or be retired.

## Completion gates

- Strict schema validation, bounded context sanitization, and negative tests.
- Provider attribution is returned per request so concurrent requests cannot overwrite one another's selected-provider metadata.
- Planner-draft request rate is bounded for both authenticated UI and API routes.
- Provider response streaming is capped before parsing to prevent unbounded response-body allocation.
- Provider-chain behavior and safe failure handling reviewed.
- TypeScript planner remains the only operational brain.
- Python prototype remains isolated.
- No secrets, provider credentials, device access, shell, browser, filesystem, or side-effecting tools are granted to the planner.
- Build and CI must pass before this phase is considered complete.
- No merge, deployment, database migration, paid provider activation, or live device operation is included.

## Explicit non-goals

This phase does not implement Virtual Master guest control, Android automation, autonomous execution, multi-user identity, production credential rotation, or live model-provider validation. Those require separate evidence and authorization.
