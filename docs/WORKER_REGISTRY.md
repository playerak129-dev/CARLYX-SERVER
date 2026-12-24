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
