# Virtual Master Integration Plan

## Objective
Integrate Virtual Master as the first execution environment without coupling the CARLYX-SERVER core to Virtual Master's undocumented internals.

## Current status
- The platform adapter boundary and registry exist.
- The Virtual Master adapter is intentionally non-operational until a supported control channel is verified.
- No claim is made that Virtual Master exposes a public API, network ADB, or remote-control endpoint.

## Public documentation and licensing findings
- The public product page describes an isolated Android guest and supported Android versions, but does not publish a developer SDK, control API, or remote automation contract.
- The published Terms of Service currently limit the license to non-commercial use and prohibit reverse engineering, decompilation, and disassembly, subject to applicable law. CARLYX must not depend on reverse engineering or modify the product. Commercial deployment must not rely on Virtual Master unless the provider grants written permission or a suitable license.
- Android's platform Virtualization Framework is a separate Android system API; its documented VM management APIs require restricted privileged permissions and are not a substitute for a public Virtual Master SDK.
- Therefore the adapter remains disabled. The preferred practical fallback is a separate Android companion on a user-controlled device, or an emulator with documented control tooling. Keep the core provider-neutral.

## Integration gates

### Gate 1 — Discover supported control surface
Inspect the installed Virtual Master version and its documented user-facing capabilities. Record:
- app version and Android host version;
- whether Virtual Master exposes an official SDK, intent contract, local service, or documented automation interface;
- whether guest networking is available and whether the guest can initiate outbound HTTPS;
- whether host-side Android Accessibility automation is viable and permitted.
Do not probe undocumented private endpoints or rely on reverse-engineered assumptions.

### Gate 2 — Select a transport
Preferred order:
1. Official, documented SDK/API if available.
2. Authenticated outbound HTTPS/WebSocket connection initiated by a companion agent inside the guest.
3. Host-side Android AccessibilityService companion, with explicit user-granted permissions.
4. Manual hand-off workflow if none of the above is reliable.
ADB is optional, not assumed. It must be explicitly enabled and verified before use.

### Gate 3 — Secure pairing
Any companion agent must:
- pair through a one-time, short-lived code;
- receive a device-specific revocable credential;
- use TLS and authenticated requests;
- accept only scoped, allow-listed commands;
- reject replayed requests and expired commands;
- send heartbeats and execution results;
- never treat text from websites or apps as authorization.

### Gate 4 — Capability-based execution
The adapter must report capabilities instead of pretending all actions are supported. Initial capability states:
- health/status: unavailable until transport is verified;
- launch application: unavailable until a documented mechanism is verified;
- screen observation: unavailable until permission and transport are verified;
- tap/type/navigation: unavailable until an approved automation mechanism is verified;
- file transfer: unavailable until a safe, scoped mechanism is verified.
Unsupported operations must return a structured UNSUPPORTED result.

### Gate 5 — Verification
Before enabling real execution:
- test pairing and revocation;
- test lost connection and reconnect;
- test duplicate command delivery and idempotency;
- test permission denial;
- test command timeout and cancellation;
- test audit-event creation;
- verify that protected actions still require server-side approval.

## Fallback policy
If Virtual Master cannot provide a stable, supported control path, keep the core server unchanged and implement another adapter (for example, a real Android device companion or an Android emulator with documented ADB support). Do not weaken security or depend on undocumented APIs to preserve the Virtual Master choice.

## Acceptance criteria
Virtual Master integration is accepted only when a real device test demonstrates authenticated pairing, at least one read-only health/status operation, safe command rejection, reconnect behavior, and auditable execution results. Until then, the adapter remains in discovery/disabled mode.
