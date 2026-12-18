import type { Pool, PoolClient } from "pg";
import { evaluateLedgerRecovery, type LedgerStatus } from "./recovery.js";
import { validateOperatorDecision, type OperatorDecisionInput } from "./operator-reconciliation.js";

interface LedgerAuditRow {
  ledger_key: string; command_id: string; worker_id: string; mission_id: string;
  action_digest: string; status: LedgerStatus; created_at: Date | string;
  completed_at: Date | string | null; has_result: boolean;
}
export type AuditWriteResult =
  | { recorded: true }
  | { recorded: false; reason: "ledger_row_missing" | "candidate_not_reconcilable" | "invalid_decision" | "decision_id_conflict" | "ledger_already_resolved" };

/** Append-only audit persistence. Never changes the command ledger or resumes missions. */
export class PostgresOperatorAuditStore {
  constructor(private readonly pool: Pool) {}

  async recordDecision(input: OperatorDecisionInput, nowMs = Date.now()): Promise<AuditWriteResult> {
    const client: PoolClient = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const selected = await client.query<LedgerAuditRow>(
        `SELECT ledger_key, command_id, worker_id, mission_id, action_digest,
                status, created_at, completed_at, (result_payload IS NOT NULL) AS has_result
         FROM carlyx_worker_command_ledger WHERE ledger_key = $1 FOR UPDATE`,
        [input.ledgerKey],
      );
      const row = selected.rows[0];
      if (selected.rowCount !== 1 || !row) {
        await client.query("ROLLBACK");
        return { recorded: false, reason: "ledger_row_missing" };
      }
      const asIso = (value: Date | string | null): string | null => {
        if (value === null) return null;
        const parsed = value instanceof Date ? value : new Date(value);
        return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : "invalid";
      };
      const candidate = {
        ledgerKey: row.ledger_key, commandId: row.command_id, workerId: row.worker_id,
        missionId: row.mission_id, actionDigest: row.action_digest,
        decision: evaluateLedgerRecovery({
          status: row.status, createdAt: asIso(row.created_at) ?? "invalid",
          completedAt: asIso(row.completed_at), hasResult: row.has_result,
        }, nowMs),
      };
      if (candidate.decision.decision !== "reconcile") {
        await client.query("ROLLBACK");
        return { recorded: false, reason: "candidate_not_reconcilable" };
      }
      if (!validateOperatorDecision(input, candidate, nowMs).valid) {
        await client.query("ROLLBACK");
        return { recorded: false, reason: "invalid_decision" };
      }

      await client.query(
        `INSERT INTO carlyx_operator_reconciliation_audit
          (decision_id, ledger_key, command_id, worker_id, mission_id,
           action_digest, actor_id, resolution, rationale, decided_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [input.decisionId, input.ledgerKey, input.commandId, input.workerId,
          input.missionId, input.actionDigest, input.actorId, input.resolution,
          input.rationale.trim(), input.decidedAt],
      );
      for (let index = 0; index < input.evidenceDigests.length; index += 1) {
        await client.query(
          `INSERT INTO carlyx_operator_reconciliation_evidence
            (decision_id, evidence_index, evidence_digest) VALUES ($1,$2,$3)`,
          [input.decisionId, index, input.evidenceDigests[index]],
        );
      }
      await client.query("COMMIT");
      return { recorded: true };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      const dbError = error as { code?: string; constraint?: string };
      if (dbError.code === "23505" &&
          dbError.constraint === "carlyx_operator_reconciliation_one_resolution_per_ledger_idx") {
        return { recorded: false, reason: "ledger_already_resolved" };
      }
      if (dbError.code === "23505" &&
          dbError.constraint === "carlyx_operator_reconciliation_audit_pkey") {
        return { recorded: false, reason: "decision_id_conflict" };
      }
      throw error;
    } finally {
      client.release();
    }
  }
}
