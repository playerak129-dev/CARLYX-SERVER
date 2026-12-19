# Phase 3N — Approval issuance threat model

| Threat | Control | Residual limitation |
|---|---|---|
| Caller fabricates verified digest list | Issue API no longer accepts a digest list; it derives digests from the vault | Trusted source capture is still external |
| Decision points to missing artifact | Vault loads every audit digest and rejects missing rows | Evidence retention and backup policy are not configured |
| Content modified after capture | Append-only table plus SHA-256 recomputation at read time | Database owner/superuser can bypass triggers |
| Evidence belongs to another operator | Vault requires audit actor and artifact actor to match caller | Current system has one configured operator, not tenant isolation |
| Evidence belongs to another ledger | Loaded ledger key must match requested ledger key | No mission ownership model yet |
| Approval is issued after expiry | Issue validates current time; database caps TTL at five minutes | Clock synchronization remains an operational requirement |
| Approval replay | Transactional row lock and one-way consumed_at update | No dispatcher consumes the authorization record yet |
| Approved action silently changes | Ledger action/payload digests are rechecked under lock | No new command reservation or execution is implemented |

## Gate before execution
A future dispatcher must consume the approval exactly once, create a new idempotent ledger reservation bound to the same immutable action digest, require fresh risk policy checks, and verify completion independently. This phase does not enable that dispatcher.
