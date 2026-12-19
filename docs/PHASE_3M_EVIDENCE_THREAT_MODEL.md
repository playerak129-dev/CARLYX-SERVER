# Phase 3M — Evidence vault threat model

| Threat | Control | Residual limitation |
|---|---|---|
| Digest supplied without matching bytes | Core computes SHA-256 from UTF-8 content on save and re-hashes on retrieval | Trusted caller must still obtain evidence from an authoritative source |
| Oversized evidence exhausts storage | 12 artifacts, 64 KiB each, 256 KiB per batch | Per-operator and per-mission quotas are not yet durable |
| Evidence changed after audit | Append-only UPDATE/DELETE/TRUNCATE triggers | Database owner/superuser can bypass application-level controls |
| Evidence reused under another actor | Ledger + actor provenance is immutable; retrieval requires matching audit actor | Single configured operator identity is not multi-tenant authorization |
| Source URL used for SSRF | URL is validated and stored as metadata only; never fetched | Does not attest that URL content was authentic at capture time |
| Unauthorized worker reads evidence | No worker API or worker credentials are connected to the vault | Future HTTP routes need separate authz and redaction review |
| DB outage or partial write | Each save batch is transactional | Backup/restore and operational monitoring remain unconfigured |
| Sensitive content stored unintentionally | Text-only, bounded content; no logs or worker exposure | No automated secret/PII redaction; caller must classify evidence before storage |

## Deployment gate
Before any production use: run migration review, test least-privilege SQL grants, configure database encryption and backups, define retention/deletion/legal-hold policy, validate source provenance, and add authenticated Core-only routes with per-operator authorization. Do not deploy based solely on passing CI.
