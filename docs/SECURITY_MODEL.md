# CARLYX CORE — Security Model (MVP)

## Trust boundaries
- User goals, imported files, web pages, app content, and model outputs are untrusted input.
- The model may propose a plan or action; it cannot grant itself permissions.
- The API and policy layer are the only authorities allowed to change mission state.
- Android agents are treated as remote, potentially stale clients.

## Approval binding
An approval must refer to a digest of the exact action payload and its relevant target.
A changed target, payload, account, amount, recipient, or publication setting requires a
new approval. Approval records must expire and be single-use where practical.

## Protected operations
Require explicit user approval before sending third-party messages, publishing or deleting
content, purchases or transfers, credential/security changes, installing software or granting
powerful Android permissions, and disclosing private data outside the trusted environment.

## Execution controls
- Enforce allowlists and deny-by-default tool permissions on the server.
- Use idempotency keys for every external side effect.
- Apply per-mission time, retry, and spending limits.
- Record append-only audit events for state transitions and approvals.
- Verify outcomes using independent evidence; a model assertion is not proof.
- Provide a server-side kill switch and revocation of agent credentials.
- Never expose database credentials or model API keys to the Android guest.

## Android agent
The future Android agent should use short-lived, revocable credentials and an outbound
authenticated connection. Accessibility permission is highly privileged and must be
explained before enablement. Do not assume undocumented Virtual Master APIs.

## Database
- Use pooled connections for application traffic and direct connections for migrations.
- Parameterize every query.
- Use transactions for state changes plus audit-event insertion.
- Use optimistic concurrency through the mission version field.
- Keep secrets out of Git and restrict database roles to minimum privileges.
- Define an explicit audit retention policy.

## Current implementation boundary
This document is a policy specification, not proof that enforcement is implemented.
The repository does not yet include authentication, a database connection, HTTP mission
routes, or an Android agent gateway.