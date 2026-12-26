Durable worker registry
=======================

PostgresWorkerRegistry stores worker identity, environment, scopes, endpoint metadata, revocation state, and a SHA-256 digest of a 256-bit opaque worker credential. The plaintext credential is returned once by provision() and is never written to the database.

Provisioning contract
---------------------
- Provisioning is operator-side; do not expose it as a public worker route.
- A worker authenticates with its opaque token; the server stores only the token digest.
- Heartbeats update server-side timestamps. Worker-provided timestamps are not trusted.
- Revocation is persistent and excludes the worker from future authentication and selection.
- Browser endpoints are HTTPS-only, fixed to /internal/execute, and reject IP literals, localhost, URL credentials, query strings, and nonstandard ports.
- Scope names are bounded and unique. Scope authorization remains a Core decision.

Activation boundary
-------------------
The registry is wired only to the opt-in heartbeat route; it is not wired to the production Browser Adapter, task polling, or command dispatch. Outbound transport credentials must come from a separate trusted secret resolver; they must not be stored in plaintext in carlyx_workers. The outbound HTTPS transport now validates every DNS A/AAAA answer at socket-connection time and pins the socket to a validated numeric address while retaining the hostname for TLS SNI and certificate verification. Hosting/network egress restrictions remain recommended defense in depth. Apply db/schema/worker_registry.sql only through a reviewed migration after staging validation and explicit approval.

## Outbound worker endpoint hardening

The transport enforces HTTPS, an exact Core-provisioned hostname allowlist, the fixed /internal/execute path, no URL credentials/query/hash, and the default HTTPS port. IP literals and common local-only hostnames are rejected. DNS resolution occurs inside the socket lookup callback; all A/AAAA answers are checked and the connection is pinned to a validated public numeric address, preventing a second DNS resolution from redirecting the socket to a private address. TLS certificate verification remains enabled and redirects are not followed. The response body is bounded and parsed as strict UTF-8 JSON with command/worker/action identity checks. No automatic retries are performed: uncertain outcomes require ledger reconciliation.

These application-level controls are defense in depth, not a substitute for hosting/network egress policy. Production activation should additionally restrict outbound network access to the required worker destinations wherever the hosting platform supports it.

## Server heartbeat boundary

The Core exposes only an opt-in authenticated heartbeat route: POST /v1/workers/:id/heartbeat. It accepts the worker's opaque bearer credential, verifies that the credential belongs to the path worker ID, and updates the server-side heartbeat timestamp. Set WORKER_HEARTBEATS_ENABLED=true only after the reviewed worker registry schema has been applied to a staging database. The default is disabled. There is no public provisioning route, worker task-polling route, or execution activation in this integration. Heartbeat authentication does not establish that a worker is independently trustworthy and must not be used as execution authorization.

## Dispatch orchestration boundary

`WorkerDispatchService` coordinates Core-side dispatch preparation, durable idempotency reservation, trusted transport-configuration resolution, one outbound request, and ledger persistence. It is dependency-injected and is not mounted as an HTTP route. Dispatch now requires an opaque in-process authorization capability issued by the MissionRunner only after the action digest, deterministic policy, checkpoint ownership, and any required one-time approval have passed. The capability is held in a module-private WeakMap and is bound to mission ID, action ID, action digest, and idempotency key; a JSON object, planner output, or copied structural marker cannot recreate it. The browser adapter revalidates this capability at the dispatch boundary. This is an in-process trust boundary, not a cryptographic token for serialization across processes: do not expose the issuer through HTTP, planner tools, or untrusted plugins, and replace it with authenticated signed/opaque claims if dispatch moves across a process boundary.

The durable reservation is committed before transport resolution and network I/O. Duplicate reservations do not trigger another send. The reservation identity is global to (missionId, actionId, idempotencyKey), not tied to the selected worker; the action payload digest also excludes worker ID and transient command timestamps. This prevents an uncertain action from being dispatched again merely because Core later selects a different worker. Reusing the same key with a different action payload is rejected as an idempotency conflict. A missing transport configuration or uncertain transport failure leaves the reservation pending for operator reconciliation; the service never retries automatically.

A worker's accepted acknowledgement is persisted as ledger status accepted, without a terminal result or completion timestamp. It is not treated as completed work; recovery policy requires reconciliation. Terminal results are successful only when the ledger confirms persistence.

Before production wiring, Core still needs a reviewed action-to-dispatch integration, a trusted secret resolver, staging tests against the reviewed database schema, and independent verification of worker evidence. No worker dispatch route, automatic execution loop, production migration, or deployment is enabled by this service.


## Trusted outbound credential resolution

The transport configuration resolver combines Core-provisioned endpoint metadata with a separate injected secret provider. It accepts only ready browser workers, requires the endpoint hostname to match its single exact allowlist entry, and enforces HTTPS plus the fixed /internal/execute path. The opaque worker bearer credential is retrieved on demand, validated for the provisioned token format, and returned only in ephemeral in-memory transport configuration. The resolver does not cache or persist credentials and fails closed when metadata, credentials, or either provider is unavailable.

No concrete secret manager is selected or connected by this module. Production wiring must inject the hosting platform's secret manager, establish a documented rotation/revocation process, and test that secrets are never emitted in logs, API responses, traces, or error messages. The resolver remains unwired; this change does not activate worker dispatch.
