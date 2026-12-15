# CARLYX execution engine — current contract

## Flow
1. A planner implementation converts a goal into a typed MissionPlan.
2. Deterministic policy checks each command against an explicit allowlist and risk classification.
3. The runner checks adapter readiness before execution.
4. Reversible actions require a single-use approval bound to the exact action digest.
5. A checkpoint is written before and after execution.
6. A verifier must provide evidence before the runner records success.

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
