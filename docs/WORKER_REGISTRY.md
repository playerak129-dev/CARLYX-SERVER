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
This class is not wired into HTTP routes or the production Browser Adapter. Outbound transport credentials must come from a separate trusted secret resolver; they must not be stored in plaintext in carlyx_workers. Network-level egress restrictions and DNS/IP validation at connection time are still required to mitigate DNS rebinding and private-network access. Apply db/schema/worker_registry.sql only through a reviewed migration after staging validation and explicit approval.
