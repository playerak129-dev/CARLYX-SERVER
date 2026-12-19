# Phase 4 — Virtual Master Feasibility and Integration Decision

Date: 2026-12-19
Status: **NO-GO for guest control; GO for a bounded host-app launch experiment only after device-side validation.**

## Executive decision

The public material reviewed for Virtual Master describes a locally hosted Android guest OS, isolated from the host Android environment, with app installation, multiple guest instances, and background operation. It does **not** publish a developer SDK, stable intent contract, command API, guest-control protocol, or supported automation interface.

The Play Store listing identifies the product as Virtual Master - Android Clone by Eden Technology HongKong Limited and describes the product's guest-OS behavior. The official website advertises the VM product and supported Android versions, but the public pages reviewed do not expose an integration contract.

Therefore CARLYX must not infer private component names, exported activities, broadcast actions, URI schemes, reflection hooks, root/Magisk hooks, accessibility automation, or undocumented IPC. Such techniques would be brittle, potentially violate the app's security boundary, and cannot be accepted as a production integration.

## Evidence reviewed

- Google Play product listing: https://play.google.com/store/apps/details?id=com.clone.android.dual.space
  - Describes Virtual Master as an Android-on-Android virtual system isolated from the host.
  - Describes guest app installation, multiple virtual systems, and background execution.
  - Lists developer support contact details.
  - The listing does not publish an SDK, API, intent action contract, or remote-control protocol.
- Product website: https://virtualmaster.app/
  - Public product material advertises a multi-version Android VM and VM management features.
  - No machine-readable integration documentation or public SDK contract was identified in the pages reviewed.
- CARLYX repository:
  - The Android companion currently supports pairing, heartbeat, command polling, and a read-only `device_diagnostics` command.
  - Its UI explicitly states that it does not control Virtual Master.
  - No Virtual Master-specific integration code or documented vendor contract exists in the Phase 3 branch.

## Capability matrix

| Capability | Evidence / status | CARLYX decision |
|---|---|---|
| Detect whether the Virtual Master package is installed | Android package-manager visibility/query can be implemented using the public package identifier, subject to Android package-visibility rules | Candidate read-only capability; not yet implemented or device-tested |
| Launch the Virtual Master host app | Generic Android launcher intents are a platform capability, not a Virtual Master guest-control API | Candidate user-approved host-app launch only; must verify on target device |
| Select a specific guest instance | No documented public contract found | Disabled |
| Boot, stop, pause, or resume a guest programmatically | No documented public contract found | Disabled |
| Install, launch, or close apps inside the guest | No documented guest-control contract found | Disabled |
| Read guest screen, files, clipboard, or app data | No documented supported bridge; crosses guest isolation boundary | Disabled |
| Execute commands inside guest | No documented supported bridge | Disabled |
| Keep guest running in background | Product listing describes background execution as a product feature; this does not grant CARLYX a control interface | No CARLYX guarantee |
| Recover a failed guest or restore a VM snapshot | No documented public automation contract found | Disabled |

## Architecture boundary

1. CARLYX Core remains the authority for policy, device identity, approvals, budgets, checkpoints, audit, and recovery.
2. The Android companion remains a host-side agent. It must not assume that host privileges or credentials automatically extend into the guest.
3. Any future Virtual Master adapter must be a separate, versioned adapter with explicit capability discovery. Unknown, missing, or changed capabilities return `unsupported` and fail closed.
4. A generic launcher action, if later validated, must be represented as `launch_host_app`, not as `boot_guest` or `control_vm`.
5. Guest-specific actions remain unavailable until the vendor supplies a documented interface and its permission, lifecycle, compatibility, and licensing terms are reviewed.
6. No arbitrary shell, root escalation, hidden activity invocation, accessibility/input injection, private API reflection, or reverse-engineered IPC is permitted.

## Required vendor clarification

Before implementing guest control, obtain written answers from Eden Technology:

- Is there an officially supported SDK, AAR, intent action, content provider, broadcast receiver, deep link, or IPC contract for third-party host applications?
- Can an integrator enumerate guest instances and receive stable guest identifiers?
- Are guest lifecycle operations (boot, pause, resume, stop, restart) supported?
- Is there a supported way to launch a specified package/activity inside a selected guest?
- What permissions, user consent, licensing, version compatibility, and distribution restrictions apply?
- Is there a test build or sample application demonstrating the supported integration?

Until the answers are documented, no guessed API is to be added.

## Device validation plan for the only candidate capability

If the user chooses to test host-app launch on a physical device:

1. Confirm the installed package is exactly `com.clone.android.dual.space`.
2. Confirm the app is installed and launchable by the Android launcher.
3. Test a normal launcher intent from the companion after explicit operator approval.
4. Record whether the host app opens, whether Android displays a confirmation or permission prompt, and whether the guest actually boots.
5. Do not infer guest boot success from the host activity opening. Require an independently observable guest-ready signal before reporting the guest as ready.
6. Test app-not-installed, disabled package, activity-not-found, launch timeout, user cancellation, and app update cases.
7. Keep the capability disabled by default and expose a manual fallback.

This experiment is not implemented by this phase because it requires the target Android device and an explicit interactive test.

## Phase 4 exit criteria

- [x] Review public product material and identify whether a supported integration contract is published.
- [x] Inspect the current CARLYX Android gateway and confirm its actual capabilities.
- [x] Record a capability matrix and fail-closed integration boundary.
- [x] Define vendor questions and target-device validation steps.
- [ ] Obtain and review official vendor integration documentation, if available.
- [ ] Validate host-app launch on the physical target device with explicit user approval.
- [ ] Validate guest lifecycle only if a documented supported API is supplied.

## Final conclusion

**Virtual Master guest control is not technically approved for implementation at this time.** The current public evidence supports treating Virtual Master as a user-operated Android VM application, not as a remotely controllable execution backend.

Phase 4 is complete as a feasibility audit and integration decision. The safe next step is to request an official integration contract from the vendor and, separately, validate only a standard user-approved host-app launch on the target device. Phase 5 autonomy must not depend on Virtual Master control until those gates pass.
