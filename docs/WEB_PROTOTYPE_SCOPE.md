# CARLYX Web Prototype — Scope

## Delivered
- Responsive Web workspace with desktop sidebar and mobile navigation.
- Overview dashboard with persistent mission counters and recent mission list.
- Mission composer with objective, optional deadline, priority, and constraints.
- Server-backed mission list, search, status filters, and activity history when Neon is configured.
- Browser-local draft fallback when Neon is unavailable; local drafts remain visible if Neon is configured later, but are not automatically migrated. Operators can export and restore local drafts using versioned JSON backups.
- Mission metadata stored in the existing Neon `missions.metadata` JSONB column.
- Temporary single-operator access gate with constant-time key comparison, login rate limiting, and an eight-hour signed HttpOnly cookie.
- Same-origin protection on dashboard mutations; browser code never receives API or database credentials.
- Integration status, public liveness/readiness probes, and settings/security notes.
- Automated tests for navigation, authenticated API usage, and HTML escaping.

## Active boundaries
- The Web dashboard is a mission-management interface, not an autonomous execution agent.
- The planning workspace can request a structured AI draft, display assumptions and risk-labelled steps, collect up to four clarification answers, and request a revised draft. The planner endpoint remains unavailable until a model provider is configured.
- Creating a mission persists a record and audit event; it does not execute external tasks, control Android, or operate Virtual Master.
- Signup, multi-user login, logout/account management, ownership isolation, and session revocation remain deferred until the end of the prototype sequence. The temporary operator key is a staging gate, not a substitute for production authentication.
- External provider credentials remain server-side only.
- The service is designed for the Neon development branch and restricted `carlyx_app_dev` role. Production Neon is not modified.
- Until `DATABASE_URL` is manually configured in Render, mission drafts are stored only in the current browser's local storage. No server persistence is active.

## Deployment prerequisite
Add the pooled `DATABASE_URL` for the `carlyx_app_dev` role on the `dev-carlyx-server` branch to the isolated Render service. The credential must be entered manually in Render's secret environment settings. After deployment, verify `/health/ready` returns HTTP 200 and test mission creation/listing in the browser.

## Next engineering gate
1. Complete the manual Render database-secret configuration and verify live Neon persistence.
2. Configure `PLANNER_API_BASE_URL`, `PLANNER_API_KEY`, and `PLANNER_MODEL` for planning-only drafts; keep execution disabled.
3. Add end-to-end browser tests for session, mission create/list, and reload persistence.
4. Complete production-grade authentication and account ownership only after the prototype workflow is accepted.
