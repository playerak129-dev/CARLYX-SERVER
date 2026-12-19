# CARLYX Browser Worker

Standalone, read-only browser worker prototype. It is not deployed or connected
to CARLYX CORE by this change.

## Environment

- `WORKER_ID`: UUID assigned by Core.
- `WORKER_SHARED_TOKEN`: random secret of at least 32 bytes, delivered only
  through a secret manager over a private transport.
- `ALLOWED_HOSTS`: comma-separated explicit host allowlist.
- `PORT`: optional HTTP listen port (default 10000).

## Current capability

Only `browser.extract_text` is accepted. The worker launches a fresh headless
Chromium process per command, disables JavaScript, blocks service workers and
downloads, permits only GET navigation requests, and bounds extracted text.
It does not support clicks, forms, uploads, downloads, scripts, publishing,
purchases, messaging, account changes or destructive actions.

## Important security limitation

DNS checks and browser request interception are defense-in-depth, not a
complete network sandbox. Chromium may resolve a hostname independently of the
Node DNS check, and DNS rebinding / unusual redirect behavior cannot be ruled
out solely by application code. Before any live deployment, enforce outbound
network policy at the container/network layer to deny loopback, private,
link-local, reserved, multicast and cloud metadata destinations for IPv4 and
IPv6. Run as a non-root user with a read-only filesystem, no mounted secrets
other than the worker token, no host mounts, no Docker socket, strict CPU /
memory / PID limits, and private TLS transport.

Do not connect this worker to production until Core-side command signing,
worker registration, replay/idempotency persistence, result verification,
cancellation and end-to-end tests are complete. No production credentials or
personal browser profile belong in this container.
