import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LEDGER_KEY = /^[a-f0-9]{64}$/;
const SHA256 = /^sha256:[a-f0-9]{64}$/;
const MAX_ARTIFACTS = 12;
const MAX_ARTIFACT_BYTES = 64 * 1024;
const MAX_TOTAL_BYTES = 256 * 1024;

export interface EvidenceInput { content: string; capturedAt: string; sourceUrl?: string; }
export interface PreparedEvidence {
  digest: string; content: string; byteLength: number; capturedAt: string; sourceUrl: string | null;
}
export type EvidenceBatchResult =
  | { valid: true; artifacts: PreparedEvidence[]; totalBytes: number }
  | { valid: false; reason: "invalid_identity" | "invalid_batch" | "invalid_content" | "artifact_too_large" | "batch_too_large" | "invalid_timestamp" | "invalid_source_url" };

export function prepareEvidenceBatch(ledgerKey: string, actorId: string, artifacts: readonly EvidenceInput[]): EvidenceBatchResult {
  if (!LEDGER_KEY.test(ledgerKey) || !UUID.test(actorId)) return { valid: false, reason: "invalid_identity" };
  if (!Array.isArray(artifacts) || artifacts.length < 1 || artifacts.length > MAX_ARTIFACTS) return { valid: false, reason: "invalid_batch" };
  const prepared: PreparedEvidence[] = [];
  const seen = new Set<string>();
  let totalBytes = 0;
  for (const item of artifacts) {
    if (!item || typeof item.content !== "string" || item.content.length === 0 || item.content.includes("\u0000") ||
        Buffer.from(item.content, "utf8").toString("utf8") !== item.content ||
        typeof item.capturedAt !== "string") return { valid: false, reason: "invalid_content" };
    const byteLength = Buffer.byteLength(item.content, "utf8");
    if (byteLength < 1 || byteLength > MAX_ARTIFACT_BYTES) return { valid: false, reason: "artifact_too_large" };
    totalBytes += byteLength;
    if (totalBytes > MAX_TOTAL_BYTES) return { valid: false, reason: "batch_too_large" };
    const capturedAtMs = Date.parse(item.capturedAt);
    if (!Number.isFinite(capturedAtMs) || capturedAtMs > Date.now() + 5 * 60_000) return { valid: false, reason: "invalid_timestamp" };
    let sourceUrl: string | null = null;
    if (item.sourceUrl !== undefined) {
      if (typeof item.sourceUrl !== "string" || item.sourceUrl.length > 2048) return { valid: false, reason: "invalid_source_url" };
      try {
        const url = new URL(item.sourceUrl);
        if (url.protocol !== "https:" || url.username || url.password || !url.hostname || (url.port !== "" && url.port !== "443"))
          return { valid: false, reason: "invalid_source_url" };
        sourceUrl = url.toString();
      } catch { return { valid: false, reason: "invalid_source_url" }; }
    }
    const digest = "sha256:" + createHash("sha256").update(item.content, "utf8").digest("hex");
    if (seen.has(digest)) return { valid: false, reason: "invalid_batch" };
    seen.add(digest);
    prepared.push({ digest, content: item.content, byteLength, capturedAt: new Date(capturedAtMs).toISOString(), sourceUrl });
  }
  return { valid: true, artifacts: prepared, totalBytes };
}

export type SaveEvidenceResult =
  | { saved: true; ledgerKey: string; digests: string[]; totalBytes: number }
  | { saved: false; reason: "invalid_batch" | "ledger_missing" | "ledger_not_pending" | "evidence_conflict" };
export type LoadEvidenceResult =
  | { loaded: true; ledgerKey: string; decisionId: string; artifacts: PreparedEvidence[] }
  | { loaded: false; reason: "invalid_identity" | "decision_missing" | "actor_mismatch" | "decision_not_eligible" | "evidence_missing" | "evidence_corrupt" };

/** Core-only storage. The vault never fetches source URLs or dispatches worker commands. */
export class PostgresEvidenceVault {
  constructor(private readonly pool: Pool) {}

  async save(input: { ledgerKey: string; actorId: string; artifacts: readonly EvidenceInput[] }): Promise<SaveEvidenceResult> {
    const prepared = prepareEvidenceBatch(input.ledgerKey, input.actorId, input.artifacts);
    if (!prepared.valid) return { saved: false, reason: "invalid_batch" };
    const client: PoolClient = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const ledger = await client.query<{ status: string; has_result: boolean; has_decision: boolean }>(
        "SELECT status, (result_payload IS NOT NULL) AS has_result, EXISTS (SELECT 1 FROM carlyx_operator_reconciliation_audit WHERE ledger_key=$1) AS has_decision FROM carlyx_worker_command_ledger WHERE ledger_key=$1 FOR SHARE",
        [input.ledgerKey]);
      if (ledger.rowCount !== 1 || !ledger.rows[0]) {
        await client.query("ROLLBACK"); return { saved: false, reason: "ledger_missing" };
      }
      if ((ledger.rows[0].status !== "reserved" && ledger.rows[0].status !== "accepted") || ledger.rows[0].has_result || ledger.rows[0].has_decision) {
        await client.query("ROLLBACK"); return { saved: false, reason: "ledger_not_pending" };
      }
      for (const artifact of prepared.artifacts) {
        await client.query(
          "INSERT INTO carlyx_evidence_artifact (ledger_key,evidence_digest,actor_id,content,byte_length,source_url,captured_at) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (ledger_key,evidence_digest) DO NOTHING",
          [input.ledgerKey, artifact.digest, input.actorId, artifact.content, artifact.byteLength, artifact.sourceUrl, artifact.capturedAt]);
        const existing = await client.query<{ actor_id: string; content: string; byte_length: number; source_url: string | null; captured_at: Date | string }>(
          "SELECT actor_id,content,byte_length,source_url,captured_at FROM carlyx_evidence_artifact WHERE ledger_key=$1 AND evidence_digest=$2",
          [input.ledgerKey, artifact.digest]);
        const row = existing.rows[0];
        const captured = row?.captured_at instanceof Date ? row.captured_at.toISOString() : row?.captured_at;
        if (existing.rowCount !== 1 || !row || row.actor_id !== input.actorId || row.content !== artifact.content ||
            Number(row.byte_length) !== artifact.byteLength || row.source_url !== artifact.sourceUrl || captured !== artifact.capturedAt) {
          await client.query("ROLLBACK"); return { saved: false, reason: "evidence_conflict" };
        }
      }
      await client.query("COMMIT");
      return { saved: true, ledgerKey: input.ledgerKey, digests: prepared.artifacts.map((a) => a.digest).sort(), totalBytes: prepared.totalBytes };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined); throw error;
    } finally { client.release(); }
  }

  async loadForDecision(input: { decisionId: string; actorId: string }): Promise<LoadEvidenceResult> {
    if (!UUID.test(input.decisionId) || !UUID.test(input.actorId)) return { loaded: false, reason: "invalid_identity" };
    const decision = await this.pool.query<{ ledger_key: string; actor_id: string; resolution: string }>(
      "SELECT ledger_key,actor_id,resolution FROM carlyx_operator_reconciliation_audit WHERE decision_id=$1", [input.decisionId]);
    const decisionRow = decision.rows[0];
    if (decision.rowCount !== 1 || !decisionRow) return { loaded: false, reason: "decision_missing" };
    if (decisionRow.actor_id !== input.actorId) return { loaded: false, reason: "actor_mismatch" };
    if (decisionRow.resolution !== "confirm_not_executed") return { loaded: false, reason: "decision_not_eligible" };
    const rows = await this.pool.query<{ evidence_digest: string; actor_id: string | null; content: string | null; byte_length: number | null; source_url: string | null; captured_at: Date | string | null }>(
      "SELECT e.evidence_digest,v.actor_id,v.content,v.byte_length,v.source_url,v.captured_at FROM carlyx_operator_reconciliation_evidence e LEFT JOIN carlyx_evidence_artifact v ON v.ledger_key=$2 AND v.evidence_digest=e.evidence_digest WHERE e.decision_id=$1 ORDER BY e.evidence_index ASC",
      [input.decisionId, decisionRow.ledger_key]);
    if (rows.rows.length < 1 || rows.rows.length > MAX_ARTIFACTS) return { loaded: false, reason: "evidence_missing" };
    const artifacts: PreparedEvidence[] = [];
    let totalBytes = 0;
    for (const row of rows.rows) {
      if (!SHA256.test(row.evidence_digest) || row.actor_id !== input.actorId || typeof row.content !== "string" || typeof row.byte_length !== "number" || row.content.includes("\u0000"))
        return { loaded: false, reason: "evidence_missing" };
      const byteLength = Buffer.byteLength(row.content, "utf8");
      const actual = "sha256:" + createHash("sha256").update(row.content, "utf8").digest("hex");
      if (actual !== row.evidence_digest || byteLength !== row.byte_length || byteLength < 1 || byteLength > MAX_ARTIFACT_BYTES)
        return { loaded: false, reason: "evidence_corrupt" };
      totalBytes += byteLength;
      if (totalBytes > MAX_TOTAL_BYTES) return { loaded: false, reason: "evidence_corrupt" };
      const capturedAtMs = row.captured_at instanceof Date ? row.captured_at.getTime() : Date.parse(row.captured_at ?? "");
      if (!Number.isFinite(capturedAtMs)) return { loaded: false, reason: "evidence_corrupt" };
      artifacts.push({ digest: row.evidence_digest, content: row.content, byteLength, sourceUrl: row.source_url, capturedAt: new Date(capturedAtMs).toISOString() });
    }
    return { loaded: true, ledgerKey: decisionRow.ledger_key, decisionId: input.decisionId, artifacts };
  }
}
