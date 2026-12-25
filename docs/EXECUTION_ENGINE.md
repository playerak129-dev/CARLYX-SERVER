# CARLYX execution engine — current contract

## Flow
1. A planner implementation converts a goal into a typed MissionPlan.
2. The server computes a canonical SHA-256 digest over mission ID, action ID, command, risk, parameters, and idempotency key; it does not trust a planner-supplied digest.
3. Deterministic policy checks each command and exact parameter shape against an explicit allowlist and risk classification.
4. The runner checks adapter readiness before execution.
5. Reversible actions require a single-use approval bound to the exact action digest.
6. A checkpoint is written before and after execution.
7. A verifier must provide evidence before the runner records success.

## Fail-closed rules
- Unknown commands are blocked.
- Model-provided risk labels never override the server allowlist.
- An unavailable adapter blocks all actions.
- An unresolved prior running checkpoint is not automatically retried.
- Adapter acceptance alone is not success; independent verification is required.
- Protected or irreversible operations are not enabled by this MVP policy.

## Extension contracts
- MissionPlanner: provider-neutral planning interface; no LLM provider is hard-coded.
- CheckpointStore: persistence adapter required for durable recovery.
- ApprovalGate: consumes a single-use approval for the exact action digest.
- ActionVerifier: supplies independent evidence.
- EnvironmentAdapter: provider-specific execution boundary.

## Current limitation
The runner is an orchestration core, not a fully autonomous production executor. A production CheckpointStore, planner provider, verification integrations, rate limits, mission-level budgets, and authenticated Android agent gateway must be connected before enabling real-world actions. Virtual Master remains fail-closed until its control channel is verified.


## Browser worker bridge (Phase 5)

BrowserWorkerAdapter is the Core-side adapter for the currently supported browser action:
- A Core-approved navigate action is mapped to the worker's narrow browser.extract_text capability.
- Worker selection is deterministic and requires a fresh heartbeat plus the browser.read scope.
- The endpoint is supplied by trusted server configuration and must pass the transport host allowlist.
- A durable command ledger reservation is acquired before network I/O. A duplicate reservation is rejected; uncertain timeouts are never automatically retried.
- The adapter accepts only a terminal completed result with bounded evidence. An accepted acknowledgement is not completion.
- Worker evidence is forwarded to the independent ActionVerifier; the runner still records success only when verification returns true.

The adapter is dependency-injected and covered by fake-worker tests. Persistent worker-registry code and a schema definition now exist, including one-time 256-bit worker credentials stored as SHA-256 digests, heartbeat timestamps, and revocation. The schema has not been applied, the registry is not wired into server routes or the production Browser Adapter, outbound per-worker transport secrets are not resolved, the production Postgres ledger is not connected to the adapter, and a concrete independent browser verifier is still required. Live browser execution therefore remains disabled. This change does not enable arbitrary browser clicks, form submissions, downloads, publishing, or shell access.
