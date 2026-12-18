# Open-source reuse audit — CARLYX Web

Date: 2026-12-18

## Decision

CARLYX should reuse mature, permissively licensed components where they remove real engineering work. It should not import a large agent framework merely because it is popular. Keep the existing Fastify + TypeScript + Neon architecture and the server-owned mission policy, approvals, checkpoints, and audit trail.

No production dependency is added by this audit. Candidate adoption must pass a small proof-of-concept, license review, security review, and CI before merging.

## Candidates

| Capability | Project | License / status | CARLYX decision |
|---|---|---|---|
| Browser automation and end-to-end tests | [microsoft/playwright](https://github.com/microsoft/playwright) | Apache-2.0 | **Adopted for the disabled browser-adapter prototype and CI fixture tests.** Pin `playwright@1.66.1` (Apache-2.0); install Chromium in CI. The adapter is disabled in the server registry and accepts only exact configured origins. This is not yet a production browser worker; public-domain execution remains disabled pending network-level egress isolation, DNS/IP validation, worker isolation, and review. |
| Multi-provider model SDK and structured outputs | [vercel/ai](https://github.com/vercel/ai) | Apache-2.0 | **Evaluate later.** Useful if provider count or streaming grows. Current Neon/Groq endpoints are OpenAI-compatible, so the existing small provider adapter is cheaper and simpler today. |
| Standard tool / integration protocol | [modelcontextprotocol/typescript-sdk](https://github.com/modelcontextprotocol/typescript-sdk) | Mixed history: new contributions Apache-2.0, existing code MIT; check package/version license | **Adopt when building external connectors.** MCP can standardize tool discovery and invocation, but every tool still needs CARLYX-side schemas, scopes, approval policy, timeouts, audit, and output validation. Do not trust remote tool descriptions as authorization. |
| Durable agent/workflow orchestration | [langchain-ai/langgraphjs](https://github.com/langchain-ai/langgraphjs) | MIT | **Run a focused prototype before considering replacement.** It offers checkpointed state and human-in-the-loop pauses. Compare its Postgres persistence and recovery model with CARLYX's existing mission/checkpoint tables; do not maintain two competing sources of truth. |
| Higher-level TypeScript agent framework | [mastra-ai/mastra](https://github.com/mastra-ai/mastra) | Core Apache-2.0; `ee/` areas use a separate Enterprise license | **Do not add alongside LangGraph.** Alternative to evaluate only if CARLYX later chooses a broad framework. Review directory-level licensing carefully. |
| Authentication and account management | [better-auth/better-auth](https://github.com/better-auth/better-auth) | MIT | **Evaluate before multi-user launch.** The current prototype access key is temporary; this may replace custom account/session code, subject to a security review and Neon/Postgres compatibility test. |
| Background job queue | [taskforcesh/bullmq](https://github.com/taskforcesh/bullmq) | MIT; requires Redis or compatible backend | **Defer.** A separate Redis service adds operational cost. First evaluate a Postgres-backed job table and worker on existing Neon infrastructure. |
| Managed/self-hosted long-running tasks | [triggerdotdev/trigger.dev](https://github.com/triggerdotdev/trigger.dev) | Open-source platform; inspect package and platform licensing per component | **Defer.** Hosted execution or self-hosting brings additional service/infrastructure and operational requirements. It is not a zero-cost assumption. |

## Architecture rules that remain CARLYX-owned

Open-source libraries may implement mechanics, but CARLYX must retain ownership of:
- mission identity, ownership, budgets, and lifecycle;
- command allowlists and deterministic risk policy;
- single-use approvals bound to exact action digests;
- secrets, connector scopes, and revocation;
- checkpoint reconciliation and idempotency;
- independent verification before reporting success;
- audit events, kill switch, and user-visible status.

An LLM or third-party tool must never grant itself permissions or bypass these controls.

## Recommended adoption order

1. Playwright in CI for browser-based smoke tests of login, mission creation, planner failure states, and reload persistence.
2. MCP SDK for one read-only connector pilot, behind a strict CARLYX tool registry.
3. Better Auth evaluation before multi-user access.
4. LangGraph.js proof-of-concept against one non-destructive mission flow; compare recovery and human approval with the current engine.
5. Only then decide whether to adopt a provider SDK or a queue framework.

## Important distinction

“Open source” means the code can be inspected and reused under its license; it does not mean model inference, hosting, browser compute, API access, or third-party services are automatically free. Provider quotas and hosting limits still apply. Review the exact license files and dependency licenses at the version pinned by CARLYX before shipping.
