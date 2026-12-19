# Phase 3D — Worker transport and idempotency boundary

## Added
- Core HTTPS transport for one already-authorized protocol-v1 command.
- Redirect blocking, exact Core-provisioned endpoint-host allowlists, strict endpoint shape, bounded streaming response reads, timeout, and result-envelope identity validation.
- No automatic retries. A timeout is an uncertain execution outcome and requires reconciliation.
- A command-ledger interface and process-local reference implementation for tests.

## Critical production gate
The in-memory ledger is not durable and is not safe across restarts or multiple Core replicas. Before deployment, implement the interface using a transactional database table with a unique key over worker, mission, action, and idempotency key; bind the stored payload digest; persist dispatch state before sending; persist the validated result exactly once. Ambiguous timeouts must enter an unknown/reconciliation state and must not be automatically re-executed.

## Transport deployment gates
- Store worker bearer tokens in a secret manager; never put them in the worker registry or planner context.
- `WorkerTransportConfig.allowedHosts` must be populated from Core-owned worker registration; planner/model output must never supply endpoint URLs or host allowlists.
- Enforce network egress allowlists at the infrastructure layer. HTTPS validation and hostname allowlists in application code are defense-in-depth, not a complete SSRF boundary by themselves.
- Worker service must be reachable only over private networking or an authenticated gateway.
- Add per-worker token rotation, revocation, request signing, rate limiting, and observability before production.
- Browser worker currently returns protocol results on success but error payloads on failure; Core maps non-2xx to a bounded transport error without treating it as a successful protocol result.
- Android remains diagnostics-only; Virtual Master control remains unverified and disabled.

No migrations, deployment, spending, production DB access, or merge in this phase.
