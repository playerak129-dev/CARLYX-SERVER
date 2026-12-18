import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { WorkerCommand, WorkerResult } from "./protocol.js";
import type { CommandLedger, Reservation } from "./ledger.js";

function stablePayloadDigest(command: WorkerCommand): string {
  const stablePayload = {
    workerId: command.workerId,
    missionId: command.missionId,
    actionId: command.actionId,
    actionDigest: command.actionDigest,
    command: command.command,
    parameters: command.parameters,
    requiredScopes: [...command.requiredScopes].sort(),
  };
  return "sha256:" + createHash("sha256").update(JSON.stringify(stablePayload)).digest("hex");
}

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
    const digest = stablePayloadDigest(command);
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

  async recordResult(key: string, result: WorkerResult): Promise<boolean> {
    // An "accepted" acknowledgement is not a terminal result. Do not close the ledger row.\n    if (result.status === "accepted") return false;\n    if (!/^[a-f0-9]{64}$/.test(key)) return false;
    const updated = await this.pool.query(
      `UPDATE carlyx_worker_command_ledger
       SET result_payload=$2::jsonb, status=$3, completed_at=now()
       WHERE ledger_key=$1 AND result_payload IS NULL
         AND command_id=$4 AND worker_id=$5 AND action_digest=$6
       RETURNING ledger_key`,
      [key, JSON.stringify(result), result.status, result.commandId,
        result.workerId, result.actionDigest],
    );
    return updated.rowCount === 1;
  }
}
