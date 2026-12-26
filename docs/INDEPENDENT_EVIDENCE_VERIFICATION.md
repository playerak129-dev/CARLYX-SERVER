# Phase 5F — Independent Evidence Verification Contract

Status: F1/F2 orchestration contracts and an F3 read-only PostgreSQL identity adapter are present on this draft branch. No isolated browser observer, MissionRunner wiring, durable L2 decision record, or live independent observation is implemented.

## Objective

A mission may be marked successful only when the requested outcome is independently confirmed. A worker's `accepted` flag, completion status, text, URL, screenshot, digest, or signature is not by itself proof that the requested browser-side effect occurred.

## Assurance levels

| Level | Meaning | Permitted use |
| --- | --- | --- |
| L0 — worker-declared | Evidence is asserted by the executing worker. | Diagnostic input only; must never complete an action. |
| L1 — integrity/provenance verified | Evidence bytes, digest, source metadata, timestamps, and durable command identities are internally consistent. | Audit and investigation; must never complete an action by itself. |
| L2 — independently confirmed | A Core-controlled verifier obtains an observation from a trust boundary independent of the executing worker and confirms the action's functional postcondition. | May complete an action only when all identity, freshness, policy, and functional checks pass. |

The provenance verifier establishes integrity and consistency of recorded provenance. It does not establish the truth of a worker claim. The authorized-browser E2E test injects a verifier stub; it is not evidence of a production independent verifier.

## Trust boundaries

1. The executing worker is untrusted for outcome truth, even when its transport is authenticated and its response is correctly bound to a command.
2. The Core verifier is separate from the worker execution adapter and does not accept the worker's own claim as its independent observation.
3. The independent observation source must be documented per action type. For browser navigation, a candidate is a separate Core-controlled browser session or observer that independently reads the resulting page state. Re-reading worker-supplied text or metadata does not qualify.
4. If no independent observation mechanism exists for an action type, the action remains unverified and cannot transition to succeeded.

## Required identity binding

Every evidence item and verification decision must be bound to the exact tuple:

- missionId
- actionId
- commandId
- workerId
- actionDigest
- idempotencyKey

The verifier must compare this tuple with Core's durable command ledger and the authorized action. Any missing, malformed, substituted, stale, or conflicting identity fails closed. Evidence from another mission, action, command, worker, or retry must not be reusable.

## Verification result contract

The assurance result distinguishes:

- `level: "L0"` — worker claim only
- `level: "L1"` — provenance/integrity checks passed
- `level: "L2"` — independent functional confirmation passed
- `status: "confirmed" | "unconfirmed" | "rejected"`
- stable machine-readable reason codes
- verifier identity/version and observation source
- observation timestamp and expiry/freshness policy
- identity tuple and action postcondition identifier

Only `status: "confirmed"` at L2 may satisfy mission completion. L0 and L1 are non-terminal evidence states, not success.

## Functional postconditions

Verification must evaluate what the user asked to happen, not merely whether a worker returned successfully. Each supported action type needs a typed postcondition contract. For browser navigation, checks include the independently observed final URL, document readiness, and eventually a task-specific page condition. The exact criteria must be explicit and must not be inferred from worker-supplied claims.

## Durability and replay resistance

The final decision record must be durably stored and linked to the command ledger. It must include the identity tuple, evidence digests, assurance level, verifier/version, observation source, decision, reason, and timestamps. A decision must be immutable or append-only; retries require a new command identity/idempotency scope. Replays, cross-command evidence reuse, and post-decision evidence mutation must be rejected.

## Required adversarial tests

- Worker claims success while the independent observer sees the wrong page.
- Worker forges or fabricates an observation.
- Worker and observer evidence have mismatched mission/action/command/worker identity.
- Evidence is replayed from an earlier attempt.
- Evidence digest is valid but the functional postcondition is false.
- Observer is unavailable, stale, or returns malformed data.
- Verifier crashes or times out; mission must not become succeeded.
- Partial completion is reported as full completion.
- An action type has no independent observer; it must remain unconfirmed.

## Implementation sequence

- F1: encode assurance levels and typed verification result; preserve fail-closed behavior.
- F2: define a Core-owned verifier interface and a separately trusted observation interface. Contract and fail-closed orchestration factory added; real observer remains pending.
- F3: bind all evidence and decisions to the full identity tuple. The read-only PostgreSQL adapter now resolves the six fields by unique command ID; it does not filter by caller-provided mission/action/worker/digest/key values. The verifier compares the returned tuple before observation. The adapter is tested with query-shape, substitution, absent-row, and ambiguous-row cases, but is not wired into production composition.
- F4: typed browser-navigation postcondition implemented: exact normalized HTTPS destination plus document-ready state, evaluated independently of worker claims. Tests cover exact match, wrong host, non-HTTPS, and document-not-ready cases.
- F5: persist immutable verification decisions and evidence references.
- F6: add adversarial tests and integrate only after Phase 5E identity-binding CI is actionable and green.

## Exit criteria

Phase 5F is not complete until a real independent observer (not a test stub) confirms a functional browser postcondition, all required identities are checked against durable Core state, the decision is durably recorded, and adversarial tests pass. A green mocked E2E test alone is insufficient.

## Current dependency and limitation

Phase 5E PR #30 remains draft and its latest recorded CI run failed before any job steps or runner allocation were reported. The root cause is not established. Phase 5F work must remain isolated and unmerged until Phase 5E receives an actionable validation run and passes. No deployment, production migration, secret provisioning, or live external browser execution is authorized by this phase.

## F2 implementation note (draft, not production-wired)

`createCoreBrowserVerifier` is a Core-side orchestration factory in `src/workers/evidence-assurance.ts`. It:
- reads the six-field command identity through an injected durable-ledger reader and rejects any mismatch before observation;
- calls an injected independent browser observer, configured with an exact trusted observer ID;
- requires an HTTPS target, exact normalized final URL match, document-ready confirmation, and a fresh observation;
- creates a frozen L2 evidence object and registers that exact object in the module-private WeakSet used by the completion gate.

The factory is deliberately not mounted in MissionRunner or any HTTP route. The injected observer must be a separate Core-controlled browser context and must not relay the executing worker's DOM, screenshot, URL claim, or session. Tests use controlled fakes; they do not establish that production dependencies exist. The current browser worker is a separate execution service, not an independent observer.

## F3 implementation note (adapter only)

`PostgresDurableCommandIdentityReader` in `src/workers/postgres-evidence-identity-reader.ts` reads the immutable identity tuple from `carlyx_worker_command_ledger` using `command_id` as the sole lookup key. It validates the returned tuple and returns it without mutating the ledger. The Core verifier remains responsible for exact six-field comparison. This adapter is not yet selected in a production composition root and does not itself create an independent observer.

## F4 implementation note (typed postcondition)

`BrowserNavigationPostcondition` and `evaluateBrowserNavigationPostcondition` now define the first supported functional postcondition. It requires an independently observed, normalized HTTPS final URL equal to the requested destination (fragment excluded) and `documentReady === true`. The verifier calls this evaluator before issuing L2. This proves only the navigation condition; it does not prove a higher-level task such as successful login, form submission, purchase, or content creation. Those require separate action-specific postconditions.
