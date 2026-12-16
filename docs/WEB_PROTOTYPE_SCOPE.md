# CARLYX Web Prototype — Scope

## Delivered in this prototype
- Responsive Web workspace with desktop sidebar and mobile navigation.
- Overview dashboard with mission counters and recent mission list.
- Mission composer with objective, optional deadline, priority, and constraints.
- Local draft list with search and status filter.
- Local activity log and session-data reset.
- Integration status placeholders and public health/readiness probes.
- Settings page describing prototype constraints and security principles.

## Explicit limitations
- Mission drafts and activity are held in page memory only; reloading clears them.
- Creating or completing a draft is a local demonstration action. It does not execute a task, call an external provider, control Android, or operate Virtual Master.
- No account registration, login, logout, or persistent user identity is implemented yet by design.
- No provider credentials are collected by the browser.
- Public health endpoints reveal service readiness only; they do not grant access to protected APIs.

## Next engineering gate
1. Verify the branch build and automated tests.
2. Deploy this branch to an isolated staging service and perform browser/mobile smoke tests.
3. Connect the mission composer to a server-side authenticated session only after the prototype UI is accepted.
4. Add persistent mission storage and ownership boundaries.
5. Implement registration, login, logout, session revocation, CSRF protection, and account isolation at the end of the prototype sequence, as agreed.
