# CARLYX BRAIN — smolagents integration plan

Status: architecture decision recorded; no Python service, runtime dependency, model key, or provider connection is installed by this document.

## Decision

Use Hugging Face `smolagents` as an isolated reasoning/tool-orchestration component, with `ToolCallingAgent` as the default agent type. Keep CARLYX CORE (Fastify + TypeScript + PostgreSQL/Neon) as the only authority for mission state, permissions, approvals, budgets, execution, checkpoints, audit records, and success verification.

Pin a reviewed stable release (initial PoC target: `smolagents==1.26.1`) rather than tracking a development branch. Recheck the exact package version, transitive dependencies, and license before adoption.

## Why ToolCallingAgent

- Produces structured tool calls that can be validated against typed contracts.
- Avoids the default design of executing model-generated Python code.
- Supports provider adapters without binding CARLYX to one model vendor.

Do not use `CodeAgent` in the CARLYX execution path. Model-generated code execution expands the attack surface and is not required for the first mission-planning use cases.

## Deployment boundary

Run the Python brain as a separate, private internal service. It must not be exposed directly to the public internet and must not receive:
- Neon database credentials or direct database access;
- operator API tokens or Android device bearer tokens;
- unrestricted shell, filesystem, browser, or Android access;
- provider credentials in prompts or model-visible tool results.

The Node.js core calls the brain over an authenticated internal interface. If the host cannot provide private service-to-service networking, do not publish an unauthenticated brain endpoint as a workaround.

## Responsibility split

### smolagents brain
- Interpret the user's goal and bounded context.
- Identify essential missing information.
- Draft assumptions, clarifying questions, ordered steps, and success criteria.
- Propose typed tool intents through a narrow CARLYX proposal interface.
- Return structured output that passes schema validation.

### CARLYX CORE
- Authenticate the operator and establish mission ownership.
- Validate every field and reject unknown capabilities.
- Apply deterministic allowlists, risk classification, budget limits, and rate limits.
- Request explicit approval for protected operations.
- Compute action digests and enforce single-use, expiring approvals.
- Dispatch only through registered adapters.
- Persist checkpoints and audit events.
- Independently verify side effects before marking a step complete.

The model cannot grant permissions, edit its own allowlist, approve an action, or report an unverified action as successful.

## Model Router

Use a provider-neutral configuration layer. The first PoC should support one configured provider and a deterministic mock provider for tests. Additional adapters (for example Qwen, Gemini, or Claude) are added only after compatibility, structured-output behavior, privacy terms, latency, and quota are checked.

- Provider/model selection is configuration, not model self-selection.
- API keys remain in the server-side secret manager.
- Never assume a free tier or permanent free quota.
- Provider fallback is allowed only for planning requests; it must not replay or dispatch side effects.
- Enforce request timeout, response-size cap, bounded retries, and per-mission token/cost budgets before enabling live inference.

## Initial proof of concept

1. Create a Python package under a separate service directory; keep it out of the Node runtime.
2. Implement a private health endpoint and a typed `POST /v1/plan` contract.
3. Start with a deterministic fake model and mock tools; no live external tools.
4. Configure `ToolCallingAgent` with only CARLYX planning/proposal tools.
5. Validate the result against a strict schema in both Python and Node.
6. Add tests for missing information, malformed model output, prompt injection in user context, unknown tool names, provider timeout, oversized output, and secret redaction.
7. Only after those tests pass, connect one explicitly configured model provider.
8. Keep all execution disabled until the core policy and independent verification gates authorize it.

## Proposed response contract

The brain returns a draft only:

```json
{
  "schemaVersion": "1",
  "summary": "string",
  "assumptions": ["string"],
  "clarifyingQuestions": [
    { "id": "q1", "question": "string", "reason": "string", "required": true }
  ],
  "steps": [
    {
      "id": "s1",
      "title": "string",
      "description": "string",
      "proposedCapability": "string",
      "riskHint": "read_only|reversible|sensitive|irreversible",
      "successCriteria": ["string"]
    }
  ],
  "risks": ["string"],
  "executionStarted": false
}
```

The core independently validates capability names and determines actual risk. `riskHint` is advisory only. The response cannot contain executable shell commands or arbitrary code.

## Acceptance criteria

- No direct public route to the Python service.
- No database or long-lived operator/device secrets in the brain process.
- No generated-code execution.
- Strict input/output size and time limits.
- Deterministic mock-based tests run without paid APIs.
- Prompt injection and unknown-tool tests prove that model output cannot bypass core policy.
- Planner failure never changes mission state or triggers an action.
- Node core remains the source of truth for approvals, execution, checkpoints, and verification.

## Explicitly not included in this phase

No dependency installation, live model API call, paid quota, production deployment, database migration, Android command expansion, browser execution, or automatic mission execution.
