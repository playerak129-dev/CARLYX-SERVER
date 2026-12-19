# Phase 3L — Durable one-time resume approvals

## Scope
Adds a PostgreSQL schema proposal and transactional store for issuing and consuming a short-lived, single-use resume approval. The store is deliberately not connected to worker dispatch.

## Issue path
- Locks and rechecks the authoritative ledger row; only unresolved reserved/accepted commands with no result qualify.
- Requires exact action and payload digests.
- Requires the matching immutable operator audit decision to be `confirm_not_executed`, with the same actor and action digest.
- Uses the same PostgreSQL evidence vault to load the exact decision and actor; actual stored bytes are re-hashed before their digest set is accepted.
- Callers cannot submit a trusted digest list. Missing, cross-actor, or cross-ledger evidence blocks issuance.
- Approval lifetime is positive and capped at five minutes; decision ID and approval ID are unique.

## Consume path
- Locks the approval row, verifies expiry and actor, then locks and rechecks the ledger and audit decision.
- Atomically sets `consumed_at` only once. Concurrent attempts are serialized; only one can consume.
- The returned record is authorization evidence only. It does not dispatch, retry, or resume a mission.

## Database protections
- Approval identity, actor, ledger, decision and digest fields are immutable.
- Only a one-way `consumed_at` transition is allowed; DELETE/TRUNCATE are rejected.
- Runtime DB role should have SELECT/INSERT and narrowly scoped UPDATE(consumed_at) only.
- Schema is proposal-only. CI applies it solely in a random disposable PostgreSQL schema.

## Boundaries and prerequisites
- Phase 3M adds bounded text evidence persistence and hash verification; Phase 3N wires that vault directly into approval issuance. Authentic source capture still depends on a trusted upstream adapter.
- Approval issuance/consumption is not wired to HTTP or dispatcher.
- No new ledger reservation is created and no worker is called.
- No production DB access, migration, deployment, merge or spending occurred.
