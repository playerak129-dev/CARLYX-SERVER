Durable worker registry
=======================

PostgresWorkerRegistry stores worker identity, environment, scopes, endpoint metadata, revocation state, and a SHA-256 digest of a 256-bit opaque worker credential. The plaintext credential is returned once by provision() and is never written to the database.

Provisioning contract
--------------------
- Provisioning is operator-side; do not expose it as a public worker route.
- A worker authenticates with its opaque token; the server stores only the token digest.
- Heartbeats update server-side timestamps. Worker-provided timestamps are not trusted.
- Revocation is persistent and excludes the worker from future authentication and selection.
- Browser endpoints are HTTPS-only, fixed to /internal/execute, and reject IP literals, localhost, URL credentials, query strings, and nonstandard ports.
- Scope names are bounded and unique. Scope authorization remains a Core decision.

Activation boundary
-------------------
The registry is wired only to the opt-in heartbeat route; it is not wired to the production Browser Adapter, task polling, or command dispatch. Outbound transport credentials must come from a separate trusted secret resolver; they must not be stored in plaintext in carlyx_workers. Network-level egress restrictions and DNS/IP validation at connection time are still required to mitigate DNS rebinding and private-network access. Apply db/schema/worker_registry.sql only through a reviewed migration after staging validation and explicit approval.

## Outbound worker endpoint hardening

The transport applies defense-in-depth hostname validation before sending: HTTPS only, exact provisioned hostname allowlist, valid DNS labels, and rejection of IP literals and common local-only suffixes. This is not DNS-rebinding protection. Production activation still requires connection-time DNS resolution and IP-range enforcement (including IPv4-mapped IPv6 and redirects), ideally at the egress proxy/firewall or through a pinned transport. A hostname check alone must never be treated as sufficient network isolation.

## Server heartbeat boundary

The Core exposes only an opt-in authenticated heartbeat route: POST /v1/workers/:id/heartbeat. It accepts the worker's opaque bearer credential, verifies that the credential belongs to the path worker ID, and updates the server-side heartbeat timestamp. Set WORKER_HEARTBEATS_ENABLED=true only after the reviewed worker registry schema has been applied to a staging database. The default is disabled. There is no public provisioning route, worker task-polling route, or execution activation in this integration. Heartbeat authentication does not establish that a worker is independently trustworthy and must not be used as execution authorization.

## Dispatch orchestration boundary

`WorkerDispatchService` coordinates Core-side dispatch preparation, durable idempotency reservation, trusted transport-configuration resolution, one outbound request, and ledger persistence. It is dependency-injected and is not mounted as an HTTP route. Dispatch now requires an opaque in-process authorization capability issued by the MissionRunner only after the action digest, deterministic policy, checkpoint ownership, and any required one-time approval have passed. The capability is held in a module-private WeakMap and is bound to mission ID, action ID, action digest, and idempotency key; a JSON object, planner output, or copied structural marker cannot recreate it. The browser adapter revalidates this capability at the dispatch boundary. This is an in-process trust boundary, not a cryptographic token for serialization across processes: do not expose the issuer through HTTP, planner tools, or untrusted plugins, and replace it with authenticated signed/opaque claims if dispatch moves across a process boundary.

The durable reservation is committed before transport resolution and network I/O. Duplicate reservations do not trigger another send. The reservation identity is global to `(missionId, actionId, idempotencyKey)`, not tied to the selected worker; the action payload digest also excludes worker ID and transient command timestamps. This prevents an uncertain action from being dispatched again merely because Core later selects a different worker. Reusing the same key with a different action payload is rejected as an idempotency conflict. A missing transport configuration or uncertain transport failure leaves the reservation pending for operator reconciliation; the service never retries automatically.

A worker's `accepted` acknowledgement is persisted as ledger status `accepted`, without a terminal result or completion timestamp. It is not treated as completed work; recovery policy requires reconciliation. Terminal results are successful only when the ledger confirms persistence.

Before production wiring, Core still needs a reviewed action-to-dispatch integration, a trusted secret resolver, connection-time DNS/IP enforcement or isolated egress, and staging tests against the reviewed database schema. No worker dispatch route, automatic execution loop, production migration, or deployment is enabled by this service.
