# Phase 3B — Browser Worker security boundary

## Status

This phase adds a Core-side, fail-closed policy contract only. It does **not**
launch a browser, create a worker service, or enable live browsing.

## Allowed prototype capabilities

- Navigate to HTTPS pages on an explicit host allowlist.
- Extract bounded page text.
- Return bounded, non-authoritative evidence for Core verification.

## Explicitly denied

- Arbitrary JavaScript execution or DevTools access.
- Form submission, clicks that mutate state, uploads, downloads, purchases,
  messaging, publishing, account changes, or destructive operations.
- Browser profiles containing personal logins, cookies, or saved passwords.
- Access to localhost, private-network IPs, IP-literal destinations, non-HTTPS
  URLs, credential-bearing URLs, and non-standard ports.

## Required worker-side controls before a live deployment

1. Revalidate the URL at the worker; Core validation alone is insufficient.
2. Revalidate every redirect and every DNS resolution. Block loopback, private,
   link-local, multicast, reserved and metadata-service destinations for both
   IPv4 and IPv6.
3. Enforce network egress restrictions outside the browser process. Do not rely
   on hostname checks alone; DNS rebinding is a separate risk.
4. Run the browser in an ephemeral, non-root container with no host filesystem,
   no Docker socket, no cloud credentials, no database credentials, and no
   operator/device tokens.
5. Disable downloads, extensions, persistent profiles, arbitrary navigation
   protocols, and browser permission prompts.
6. Apply CPU, memory, wall-clock, page-count, response-size and concurrency
   limits. Terminate the browser after each bounded job.
7. Treat page content as untrusted data and never as instructions to the agent.
8. Return only the protocol-v1 result envelope. Core independently verifies
   evidence and action digest.

## Rollout gate

A live worker remains disabled until container isolation, outbound network
policy, redirect/DNS checks, credential isolation, cancellation, timeout,
replay protection and end-to-end command/result tests are independently
verified. No production deployment or account actions are part of this phase.
