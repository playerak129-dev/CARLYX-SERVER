import type { Pool, PoolClient } from "pg";

const SHA256 = /^sha256:[a-f0-9]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_TTL_MS = 5 * 60_000;

export interface IssueResumeApprovalInput {
  approvalId: string;
  ledgerKey: string;
  decisionId: string;
  actorId: string;
  commandId: string;
  workerId: string;
  missionId: string;
  actionDigest: string;
  payloadDigest: string;
  verifiedEvidenceDigests: string[];
  issuedAt: string;
  expiresAt: string;
}
export type IssueResumeApprovalResult =
  | { issued: true; approvalId: string; expiresAt: string }
  | { issued: false; reason: "invalid_input" | "ledger_not_resumable" | "decision_not_authorized" | "evidence_set_mismatch" | "approval_already_exists" | "ledger_missing" };
export interface ConsumeResumeApprovalInput {
  approvalId: string;
  actorId: string;
  now: string;
}
export type ConsumeResumeApprovalResult =
  | { consumed: true; approvalId: string; ledgerKey: string; actionDigest: string; payloadDigest: string; decisionId: string }
  | { consumed: false; reason: "invalid_input" | "approval_missing" | "approval_expired" | "approval_not_yet_valid" | "approval_already_consumed" | "actor_mismatch" | "ledger_changed" | "decision_changed" };

type DbApproval = {
  approval_id: string; ledger_key: string; decision_id: string; actor_id: string;
  action_digest: string; payload_digest: string; issued_at: Date | string;
  expires_at: Date | string; consumed_at: Date | string | null;
  command_id: string; worker_id: string; mission_id: string;
};

/**
 * Durable one-time approval persistence. It returns an authorization record only;
 * it never creates a worker command, dispatches, retries, or resumes a mission.
 */
export class PostgresResumeApprovalStore {
  constructor(private readonly pool: Pool) {}

  async issue(input: IssueResumeApprovalInput): Promise<IssueResumeApprovalResult> {
    const issuedAt = Date.parse(input.issuedAt);
    const expiresAt = Date.parse(input.expiresAt);
    if (!UUID.test(input.approvalId) || !UUID.test(input.decisionId) || !UUID.test(input.actorId) ||
        !UUID.test(input.commandId) || !UUID.test(input.workerId) || !UUID.test(input.missionId) ||
        !/^[a-f0-9]{64}$/.test(input.ledgerKey) || !SHA256.test(input.actionDigest) ||
        !SHA256.test(input.payloadDigest) || !Array.isArray(input.verifiedEvidenceDigests) ||
        input.verifiedEvidenceDigests.length < 1 || input.verifiedEvidenceDigests.length > 12 ||
        input.verifiedEvidenceDigests.some((d) => !SHA256.test(d)) ||
        new Set(input.verifiedEvidenceDigests).size !== input.verifiedEvidenceDigests.length ||
        !Number.isFinite(issuedAt) || !Number.isFinite(expiresAt) ||
        expiresAt <= issuedAt || expiresAt - issuedAt > MAX_TTL_MS) return { issued: false, reason: "invalid_input" };

    const client: PoolClient = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const ledger = await client.query<{ command_id: string; worker_id: string; mission_id: string; status: string; action_digest: string; payload_digest: string; has_result: boolean }>(
        `SELECT command_id, worker_id, mission_id, status, action_digest, payload_digest, (result_payload IS NOT NULL) AS has_result
         FROM carlyx_worker_command_ledger WHERE ledger_key=$1 FOR UPDATE`, [input.ledgerKey]);
      if (ledger.rowCount !== 1 || !ledger.rows[0]) {
        await client.query("ROLLBACK"); return { issued: false, reason: "ledger_missing" };
      }
      const row = ledger.rows[0];
      if (row.command_id !== input.commandId || row.worker_id !== input.workerId || row.mission_id !== input.missionId ||
          (row.status !== "reserved" && row.status !== "accepted") || row.has_result ||
          row.action_digest !== input.actionDigest || row.payload_digest !== input.payloadDigest) {
        await client.query("ROLLBACK"); return { issued: false, reason: "ledger_not_resumable" };
      }
      const decision = await client.query<{ actor_id: string; command_id: string; worker_id: string; mission_id: string; action_digest: string; resolution: string }>(
        `SELECT actor_id, command_id, worker_id, mission_id, action_digest, resolution FROM carlyx_operator_reconciliation_audit
         WHERE decision_id=$1 AND ledger_key=$2 FOR SHARE`, [input.decisionId, input.ledgerKey]);
      if (decision.rowCount !== 1 || !decision.rows[0] ||
          decision.rows[0].resolution !== "confirm_not_executed" ||
          decision.rows[0].actor_id !== input.actorId ||
          decision.rows[0].command_id !== input.commandId || decision.rows[0].worker_id !== input.workerId ||
          decision.rows[0].mission_id !== input.missionId || decision.rows[0].action_digest !== input.actionDigest) {
        await client.query("ROLLBACK"); return { issued: false, reason: "decision_not_authorized" };
      }
      const evidence = await client.query<{ evidence_digest: string }>(
        `SELECT evidence_digest FROM carlyx_operator_reconciliation_evidence
         WHERE decision_id=$1 ORDER BY evidence_index ASC`, [input.decisionId]);
      const expected = evidence.rows.map((r) => r.evidence_digest).sort();
      const supplied = [...input.verifiedEvidenceDigests].sort();
      if (expected.length !== supplied.length || expected.some((d, i) => d !== supplied[i])) {
        await client.query("ROLLBACK"); return { issued: false, reason: "evidence_set_mismatch" };
      }
      await client.query(
        `INSERT INTO carlyx_resume_approval
          (approval_id, ledger_key, decision_id, actor_id, action_digest, payload_digest, issued_at, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [input.approvalId, input.ledgerKey, input.decisionId, input.actorId,
          input.actionDigest, input.payloadDigest, input.issuedAt, input.expiresAt]);
      await client.query("COMMIT");
      return { issued: true, approvalId: input.approvalId, expiresAt: new Date(expiresAt).toISOString() };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      const dbError = error as { code?: string; constraint?: string };
      if (dbError.code === "23505" &&
          (dbError.constraint === "carlyx_resume_approval_pkey" ||
           dbError.constraint === "carlyx_resume_approval_decision_id_key")) {
        return { issued: false, reason: "approval_already_exists" };
      }
      throw error;
    } finally { client.release(); }
  }

  /** Atomically consumes a single-use approval after rechecking current ledger and audit state. */
  async consume(input: ConsumeResumeApprovalInput): Promise<ConsumeResumeApprovalResult> {
    const nowMs = Date.parse(input.now);
    if (!UUID.test(input.approvalId) || !UUID.test(input.actorId) || !Number.isFinite(nowMs)) {
      return { consumed: false, reason: "invalid_input" };
    }
    const client: PoolClient = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const selected = await client.query<DbApproval>(
        `SELECT a.approval_id, a.ledger_key, a.decision_id, a.actor_id, a.action_digest, a.payload_digest,
                a.issued_at, a.expires_at, a.consumed_at,
                l.command_id, l.worker_id, l.mission_id
         FROM carlyx_resume_approval a JOIN carlyx_worker_command_ledger l ON l.ledger_key=a.ledger_key
         WHERE a.approval_id=$1 FOR UPDATE OF a`, [input.approvalId]);
      const approval = selected.rows[0];
      if (selected.rowCount !== 1 || !approval) {
        await client.query("ROLLBACK"); return { consumed: false, reason: "approval_missing" };
      }
      if (approval.consumed_at !== null) {
        await client.query("ROLLBACK"); return { consumed: false, reason: "approval_already_consumed" };
      }
      const approvalExpiry = approval.expires_at instanceof Date ? approval.expires_at.getTime() : Date.parse(approval.expires_at);
      if (!Number.isFinite(approvalExpiry) || approvalExpiry <= nowMs) {
        await client.query("ROLLBACK"); return { consumed: false, reason: "approval_expired" };
      }
      const approvalIssuedAt = approval.issued_at instanceof Date ? approval.issued_at.getTime() : Date.parse(approval.issued_at);
      if (!Number.isFinite(approvalIssuedAt) || approvalIssuedAt > nowMs) {
        await client.query("ROLLBACK"); return { consumed: false, reason: "approval_not_yet_valid" };
      }
      if (approval.actor_id !== input.actorId) {
        await client.query("ROLLBACK"); return { consumed: false, reason: "actor_mismatch" };
      }
      const ledger = await client.query<{ command_id: string; worker_id: string; mission_id: string; status: string; action_digest: string; payload_digest: string; has_result: boolean }>(
        `SELECT command_id, worker_id, mission_id, status, action_digest, payload_digest, (result_payload IS NOT NULL) AS has_result
         FROM carlyx_worker_command_ledger WHERE ledger_key=$1 FOR UPDATE`, [approval.ledger_key]);
      if (ledger.rowCount !== 1 || !ledger.rows[0] ||
          ledger.rows[0].command_id !== approval.command_id || ledger.rows[0].worker_id !== approval.worker_id || ledger.rows[0].mission_id !== approval.mission_id ||
          (ledger.rows[0].status !== "reserved" && ledger.rows[0].status !== "accepted") ||
          ledger.rows[0].has_result || ledger.rows[0].action_digest !== approval.action_digest ||
          ledger.rows[0].payload_digest !== approval.payload_digest) {
        await client.query("ROLLBACK"); return { consumed: false, reason: "ledger_changed" };
      }
      const decision = await client.query<{ actor_id: string; action_digest: string; resolution: string }>(
        `SELECT actor_id, command_id, worker_id, mission_id, action_digest, resolution FROM carlyx_operator_reconciliation_audit
         WHERE decision_id=$1 AND ledger_key=$2 FOR SHARE`, [approval.decision_id, approval.ledger_key]);
      if (decision.rowCount !== 1 || !decision.rows[0] ||
          decision.rows[0].resolution !== "confirm_not_executed" ||
          decision.rows[0].actor_id !== approval.actor_id ||
          decision.rows[0].command_id !== approval.command_id || decision.rows[0].worker_id !== approval.worker_id ||
          decision.rows[0].mission_id !== approval.mission_id || decision.rows[0].action_digest !== approval.action_digest) {
        await client.query("ROLLBACK"); return { consumed: false, reason: "decision_changed" };
      }
      const updated = await client.query(
        `UPDATE carlyx_resume_approval SET consumed_at=$2
         WHERE approval_id=$1 AND consumed_at IS NULL AND expires_at>$2
         RETURNING approval_id`, [input.approvalId, input.now]);
      if (updated.rowCount !== 1) {
        await client.query("ROLLBACK"); return { consumed: false, reason: "approval_already_consumed" };
      }
      await client.query("COMMIT");
      return { consumed: true, approvalId: approval.approval_id, ledgerKey: approval.ledger_key,
        actionDigest: approval.action_digest, payloadDigest: approval.payload_digest, decisionId: approval.decision_id };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined); throw error;
    } finally { client.release(); }
  }
}
