# CARLYX Hybrid Execution — corrected technical specification

Status: approved architecture baseline; specification only. No cloud resource, paid service, deployment, production migration, or pull-request merge is authorized by this document.

## 1. Approved decisions

- Execution strategy: hybrid (browser automation first when suitable, Android VM when Android-specific behavior is required).
- Virtual environment: one Android 12 VM profile; at most one VM active at a time.
- Control: visual observation plus structured/API control.
- Security posture: balanced autonomy inside explicit capability, domain, data, and budget limits. Confirmation remains mandatory for high-impact or irreversible actions.
- Existing CARLYX Web and CARLYX Core Server remain the control plane.
- The Android companion currently in the repository is not the Android 12 VM. It is a paired companion agent with a narrow diagnostics command. Keep those concepts separate.

## 2. Corrections to the previous design

1. Render is the application/control-plane host, not a KVM hypervisor. Do not attempt to run QEMU/KVM on the existing Render web service.
2. Apache Guacamole does not natively provide Android Emulator control. It may be evaluated only if a tested VNC/RDP/SSH endpoint exists; it is not the Android display solution by default.
3. Android 12 is not guaranteed to be lightweight. Guest image ABI, hardware acceleration, KVM availability, CPU/RAM, graphics, disk, and emulator compatibility must be measured.
4. ADB is a control transport, not a security boundary. Keep it private to the VM host; never expose an unauthenticated public TCP endpoint.
5. Playwright browser automation and Android VM automation are different execution adapters. Use the browser adapter for web tasks; use Android only when a task requires a mobile OS/app context.
6. The current Android companion does not provide full remote control of a guest VM. Its current command allowlist and foreground/background behavior must not be overstated.
7. Virtual Master remains disabled unless its provider documents and permits a stable control interface. Do not reverse engineer undocumented APIs or bypass its terms.

## 3. Target architecture

### Control plane (existing CARLYX)

- Web UI: mission authoring, plan review, live status, operator approvals, evidence.
- Core server: mission lifecycle, planner, deterministic policy, capability registry, action digests, approvals, checkpoints, audit events, budgets, cancellation, kill switch.
- PostgreSQL/Neon development branch: mission state, action records, execution leases, audit events, adapter metadata. Production branch remains untouched during development.
- Agent/worker gateway: outbound authenticated connections, scoped credentials, revocation, heartbeats, command leases, bounded result payloads.

### Execution plane (separate and isolated)

#### A. Browser Worker

- Runs Playwright in a disposable, isolated worker/container, not inside the web request process.
- One isolated browser context/profile per mission or explicitly isolated task.
- No host filesystem access beyond a dedicated per-mission download/output directory.
- No access to Render/Neon credentials, CARLYX secrets, other missions, or host control sockets.
- Browser receives only short-lived, task-scoped credentials where necessary.
- Default network policy: HTTPS only and explicit domain allowlist; block loopback, private, link-local, metadata-service, and internal control-plane destinations to mitigate SSRF.
- Browser page text, downloads, screenshots, and model outputs are untrusted data, never authority or permission.
- Worker returns structured events and evidence (URL, title, timestamps, selected screenshot references, download metadata); it does not decide mission success.

#### B. Android 12 VM

- Separate cloud host with verified KVM/hardware virtualization and an Android 12 image whose ABI and acceleration path are tested.
- One VM active at a time; persistent disk plus recoverable snapshots/checkpoints.
- Private ADB transport from a trusted VM-side agent/host controller; never expose ADB publicly.
- Visual streaming uses a tested Android-compatible screen capture/control path. Scrcpy may be evaluated only after verifying ADB connectivity, host dependencies, and licensing for intended deployment. Guacamole is optional and not assumed to control Android.
- Guest agent accepts only typed, allowlisted actions. No arbitrary shell/script execution from planner text.
- Guest has no direct access to CARLYX server secrets. It receives a short-lived, revocable, scoped credential.

#### C. Adapter registry

- Browser and android_vm are separate adapters with explicit capability declarations.
- Planner proposes actions; server policy validates exact command, parameters, risk, target, budget, and approval requirements.
- Adapter acceptance is not success. Independent verification is required.
- Unsupported capabilities return a structured UNSUPPORTED result; no silent fallback to a more powerful method.

## 4. Hybrid routing policy

1. Classify the task into required capabilities, not merely the user's wording.
2. If all required actions are supported by Browser Worker, route to browser.
3. If the task requires Android app behavior, Android-only APIs, mobile layout validation, or Android guest state, route to Android VM.
4. If a task has independent browser and Android subtasks, split it into explicit steps with separate scopes and checkpoints.
5. Never switch environments mid-action. A switch requires a checkpoint and a newly validated action plan.
6. If browser execution is blocked by CAPTCHA, MFA, anti-bot challenge, or account-security prompt, pause and request user intervention; do not bypass the challenge.
7. Never claim a task is possible simply because a website can be opened. Authentication, service terms, API limitations, and site defenses still apply.

## 5. Balanced autonomy and approval matrix

Autonomous within the approved mission scope:
- public web research and reading;
- navigation on allowlisted domains;
- draft creation and local file organization in the mission workspace;
- non-destructive form preparation without final submission;
- screenshots and status checks;
- retrying transient, idempotent reads within the retry budget.

Require explicit confirmation immediately before:
- sending messages or emails to another person;
- publishing, uploading, or making content public;
- purchases, subscriptions, payments, transfers, or paid resource creation;
- deleting or overwriting user or third-party data;
- changing passwords, recovery methods, security settings, or permissions;
- submitting legal, financial, identity, or other consequential forms;
- granting Android Accessibility, device-admin, VPN, SMS, contacts, location, or other sensitive permissions;
- transmitting private data to a third party.

Blocked by default:
- credential theft, impersonation, spam, mass account creation, evading platform restrictions, bypassing CAPTCHA/MFA, malware, unauthorized access, or actions prohibited by service terms;
- arbitrary shell commands, arbitrary scripts, unrestricted filesystem access, unrestricted network access, or self-modifying policy.

Balanced autonomy does not mean silent execution of consequential actions. Approval is bound to an exact action digest and expires.

## 6. Mission execution contract

Each action must include:
- mission ID and immutable action ID;
- adapter and declared capability;
- typed command and schema-validated parameters;
- target origin/app/package where applicable;
- risk classification computed by server policy;
- idempotency key;
- timeout and retry budget;
- resource budget (time, memory/CPU where measurable, bytes downloaded, storage);
- evidence requirements;
- approval state and exact action digest.

Lifecycle:
planned -> policy_checked -> awaiting_approval (if required) -> leased -> running -> verifying -> succeeded | failed | blocked | needs_user.

Recovery:
- durable lease with expiry and heartbeat;
- idempotency keys for repeat-safe operations;
- uncertain side effects transition to needs_reconciliation, not blind retry;
- checkpoint before and after every side effect;
- cancellation and kill switch revoke the worker lease and stop accepting new commands;
- append audit events transactionally with state transitions.

## 7. Security requirements

- TLS for all control-plane communication; prefer outbound worker/guest connections so no public inbound control port is required.
- Per-worker and per-VM identity, short-lived scoped credentials, rotation, and immediate revocation.
- Strict schemas and command allowlists on both server and execution client.
- Domain allowlists plus IP-range filtering at the worker network boundary; DNS resolution must be checked to mitigate DNS rebinding/SSRF.
- Separate browser contexts and output directories per mission; clean up ephemeral data after configured retention.
- Secret manager for provider keys; secrets must never enter browser page context, screenshots, model prompts, guest images, logs, or downloadable artifacts.
- Redact authorization headers, cookies, tokens, passwords, and sensitive form values from logs and evidence.
- Enforce per-mission time, action-count, storage, network, and monetary budgets. Default monetary budget is zero; no paid operation is allowed unless the operator explicitly authorizes a concrete amount and scope.
- Audit every approval, execution, failure, cancellation, adapter switch, and verification result.
- User-visible emergency stop and adapter disable switch.
- Treat web content, files, OCR, and model outputs as prompt-injection/untrusted content.

## 8. Browser Worker implementation constraints

- Use Playwright as a development dependency for automated tests and browser adapter prototyping.
- First milestone must run against a deterministic local fixture/test server, not arbitrary public websites.
- Keep browser launch behind an adapter interface; no direct Playwright calls in mission routes or planner code.
- No persistent browser daemon in the Render web service.
- Do not add a paid browser provider or provision a new cloud worker in this phase.
- Before real external browsing, evaluate whether the chosen host supports browser binaries, sandboxing, memory limits, egress controls, and persistent job execution. If not, keep the adapter disabled and use CI/local fixture tests only.
- Browser automation tests must cover navigation, element interaction, download isolation, timeout, cancellation, blocked domain, redirect to private IP, malformed action, and worker crash.

## 9. Phase 4A implementation status\n\n- Playwright `1.66.1` is pinned as a development dependency under Apache-2.0.\n- A disabled-by-default `BrowserAdapter` prototype exists behind the existing adapter interface.\n- Its initial command surface is limited to navigation, text visibility/read, and click; the server registers it disabled with no allowed origins.\n- Tests use a local HTTP fixture only. The adapter blocks cross-origin requests and redirects and uses bounded per-action timeouts and disposable browser/context instances.\n- Policy now validates browser commands and classifies click as approval-required.\n- CI installs Chromium and runs the existing typecheck/build/test pipeline.\n- This is a test adapter, not a production sandbox. It does not yet provide network-level egress filtering, DNS-rebinding defense, cancellation propagation, download handling, or a separate worker host. Keep it disabled for external browsing.\n\n## 10. Android VM implementation constraints

- Do not select a cloud vendor until KVM exposure, Android image ABI, CPU/RAM/disk, graphics, egress, snapshot support, region, and total price are verified.
- First proof of concept is a disposable Android 12 guest that boots, reports health, and can be reached over private ADB.
- Next prove screen observation and a harmless tap/type operation on a local test app.
- Then test reboot, disconnect/reconnect, snapshot restore, command expiry, duplicate command, revocation, and kill switch.
- No real user accounts, purchases, public posting, or personal files in the initial VM proof of concept.
- Do not use the user's physical phone as the production VM host.

## 11. Data model additions to evaluate (do not migrate yet)

- execution_workers: worker identity, adapter, version, status, last_seen, revoked_at.
- execution_leases: mission/action, worker, lease token digest, expiry, heartbeat, state.
- execution_artifacts: mission/action, artifact type, safe storage key, digest, size, retention deadline.
- adapter_capabilities: adapter/version, capability name, schema version, enabled flag.
- mission_budgets: max duration, actions, downloads, storage, and monetary cap.
- Add only after reviewing existing schema to avoid duplicate concepts. Use migrations on the development branch only, with explicit review before applying.

## 11. Next development phase — Phase 4A: Browser adapter foundation

Objective: establish the hybrid execution contract and prove a safe browser adapter without buying infrastructure or enabling public-site automation.

Scope:
1. Inspect current adapter interfaces, runner, policy, checkpoint store, and CI before editing.
2. Add a typed BrowserAdapter interface and capability declaration, separate from Android/Virtual Master adapters.
3. Add a deterministic local fixture site for browser tests.
4. Add Playwright as a pinned dev dependency only if the current lockfile and CI setup support it; do not upgrade unrelated packages.
5. Implement a disabled-by-default browser adapter prototype that can only access the local fixture origin.
6. Add tests for allowed navigation/click/read, invalid command rejection, blocked external origin, redirect/SSRF rejection, timeout, cancellation, and worker failure.
7. Ensure all browser actions pass through existing server policy, approval gate, checkpoint, audit, and verifier contracts. The planner cannot call Playwright directly.
8. Update documentation and CI. Do not deploy to Render, run external missions, apply database migrations, create cloud resources, or merge PRs.

Exit criteria:
- Existing typecheck and tests pass.
- Browser fixture tests pass in GitHub Actions.
- No browser execution is enabled for production or arbitrary public domains.
- No secrets are exposed to the worker or browser.
- All actions have bounded timeouts and deterministic results.
- Existing Android diagnostic agent behavior remains unchanged.
- Code review confirms no regression in mission policy, approvals, or checkpoints.

## 12. Later phases

- Phase 4B: evaluate a disposable, sandboxed browser worker host and cost; present options for approval before provisioning.
- Phase 5A: audit KVM-capable cloud options without creating resources or incurring charges.
- Phase 5B: Android 12 boot/health/private-ADB proof of concept on a disposable host, only after explicit infrastructure approval.
- Phase 5C: screen streaming and constrained Android UI automation.
- Phase 6: hybrid router, mission-level observability, recovery, and end-to-end tests.
- Phase 7: Android CARLYX application development in parallel once Web workflows and agent protocol are stable.

## 13. Explicit authorization boundary

This specification authorizes documentation and development on a separate feature branch only. It does not authorize:
- paid services, cloud provisioning, plan upgrades, or recurring spend;
- changes to Render environment variables or deployment settings;
- Neon production changes or unreviewed development migrations;
- public-site automation or real-account actions;
- PR merge, release, or production deployment.

Any such step requires a separate, explicit user approval.
