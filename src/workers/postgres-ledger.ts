import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { stableWorkerPayloadDigest, type WorkerCommand, type WorkerResult } from "./protocol.js";
import type { CommandLedger, Reservation } from "./ledger.js";
import { evaluateLedgerRecovery, type LedgerStatus, type RecoveryDecision } from "./recovery.js";


function ledgerKey(command: WorkerCommand): string {
  return createHash("sha256").update(JSON.stringify([
    command.workerId, command.missionId, command.actionId, command.idempotencyKey,
  ])).digest("hex");
}

/**
 * Durable ledger implementation. The table must be provisioned separately using
 * db/schema/worker_command_ledger.sql. This class never runs migrations.
 */
export class PostgresCommandLedger implements CommandLedger {
  constructor(private readonly pool: Pool) {}

  async reserve(command: WorkerCommand): Promise<Reservation> {
    const key = ledgerKey(command);
    const digest = stableWorkerPayloadDigest(command);
    const client: PoolClient = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const inserted = await client.query(
        `INSERT INTO carlyx_worker_command_ledger
          (ledger_key, worker_id, mission_id, action_id, idempotency_key,
           command_id, action_digest, payload_digest, command_payload, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,'reserved')
         ON CONFLICT (worker_id, mission_id, action_id, idempotency_key) DO NOTHING
         RETURNING ledger_key`,
        [key, command.workerId, command.missionId, command.actionId,
          command.idempotencyKey, command.commandId, command.actionDigest,
          digest, JSON.stringify(command)],
      );
      if (inserted.rowCount === 1) {
        await client.query("COMMIT");
        return { accepted: true, key, payloadDigest: digest };
      }
      const existing = await client.query<{ payload_digest: string }>(
        `SELECT payload_digest FROM carlyx_worker_command_ledger
         WHERE worker_id=$1 AND mission_id=$2 AND action_id=$3 AND idempotency_key=$4
         FOR UPDATE`,
        [command.workerId, command.missionId, command.actionId, command.idempotencyKey],
      );
      await client.query("COMMIT");
      if (existing.rowCount !== 1 || !existing.rows[0]) throw new Error("worker_ledger_conflict_row_missing");
      return existing.rows[0].payload_digest === digest
        ? { accepted: false, reason: "already_reserved" }
        : { accepted: false, reason: "idempotency_conflict" };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  /** Records an ACK without marking the command complete or storing it as a terminal result. */
  async recordAccepted(key: string, result: WorkerResult): Promise<boolean> {
    if (result.status !== "accepted" || !/^[a-f0-9]{64}$/.test(key)) return false;
    const updated = await this.pool.query(
      `UPDATE carlyx_worker_command_ledger
       SET status='accepted'
       WHERE ledger_key=$1 AND status='reserved' AND result_payload IS NULL
         AND command_id=$2 AND worker_id=$3 AND action_digest=$4
       RETURNING ledger_key`,
      [key, result.commandId, result.workerId, result.actionDigest],
    );
    return updated.rowCount === 1;
  }

  async recordResult(key: string, result: WorkerResult): Promise<boolean> {
    if (result.status === "accepted" || !/^[a-f0-9]{64}$/.test(key)) return false;
    const updated = await this.pool.query(
      `UPDATE carlyx_worker_command_ledger
       SET result_payload=$2::jsonb, status=$3, completed_at=now()
       WHERE ledger_key=$1 AND status IN ('reserved','accepted') AND result_payload IS NULL
         AND command_id=$4 AND worker_id=$5 AND action_digest=$6
       RETURNING ledger_key`,
      [key, JSON.stringify(result), result.status, result.commandId,
        result.workerId, result.actionDigest],
    );
    return updated.rowCount === 1;
  }
  /**
   * Read-only recovery scan. It returns pending rows with a policy decision;
   * it never dispatches, mutates ledger state, or treats a worker ACK as success.
   */
  async loadRecoveryCandidates(
    limit = 50,
    nowMs = Date.now(),
    leaseMs = 90_000,
  ): Promise<Array<{
    ledgerKey: string;
    commandId: string;
    workerId: string;
    missionId: string;
    actionDigest: string;
    decision: RecoveryDecision;
  }>> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
      throw new RangeError("recovery_limit_out_of_range");
    }
    const rows = await this.pool.query<{
      ledger_key: string;
      command_id: string;
      worker_id: string;
      mission_id: string;
      action_digest: string;
      status: LedgerStatus;
      created_at: Date | string;
      completed_at: Date | string | null;
      has_result: boolean;
    }>(
      `SELECT ledger_key, command_id, worker_id, mission_id, action_digest,
              status, created_at, completed_at, (result_payload IS NOT NULL) AS has_result
       FROM carlyx_worker_command_ledger
       WHERE status IN ('reserved', 'accepted')
       ORDER BY created_at ASC
       LIMIT $1`,
      [limit],
    );
    const asIso = (value: Date | string | null): string | null => {
      if (value === null) return null;
      const parsed = value instanceof Date ? value : new Date(value);
      return Number.isFinite(parsed.getTime()) ? parsed.toISOString() : "invalid";
    };
    return rows.rows.map((row) => ({
      ledgerKey: row.ledger_key,
      commandId: row.command_id,
      workerId: row.worker_id,
      missionId: row.mission_id,
      actionDigest: row.action_digest,
      decision: evaluateLedgerRecovery({
        status: row.status,
        createdAt: asIso(row.created_at) ?? "invalid",
        completedAt: asIso(row.completed_at),
        hasResult: row.has_result,
      }, nowMs, leaseMs),
    }));
  }

}
