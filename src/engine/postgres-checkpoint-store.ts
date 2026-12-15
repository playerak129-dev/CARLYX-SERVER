import type { Pool } from "pg";
import type { CheckpointStore, ExecutionCheckpoint } from "./contracts.js";
export class PostgresCheckpointStore implements CheckpointStore {
  constructor(private readonly pool: Pool) {}
  async save(checkpoint: ExecutionCheckpoint): Promise<void> {
    await this.pool.query(
      `INSERT INTO mission_execution_checkpoints (mission_id, action_id, status, attempts, updated_at, evidence, reason)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (mission_id, action_id) DO UPDATE SET
         status = EXCLUDED.status, attempts = EXCLUDED.attempts,
         updated_at = EXCLUDED.updated_at, evidence = EXCLUDED.evidence, reason = EXCLUDED.reason`,
      [checkpoint.missionId, checkpoint.actionId, checkpoint.status, checkpoint.attempts,
        checkpoint.updatedAt, checkpoint.evidence ?? null, checkpoint.reason ?? null],
    );
  }
  async get(missionId: string, actionId: string): Promise<ExecutionCheckpoint | null> {
    const result = await this.pool.query(
      `SELECT mission_id, action_id, status, attempts, updated_at, evidence, reason
       FROM mission_execution_checkpoints WHERE mission_id = $1 AND action_id = $2`,
      [missionId, actionId],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      missionId: row.mission_id, actionId: row.action_id, status: row.status,
      attempts: row.attempts, updatedAt: new Date(row.updated_at).toISOString(),
      ...(row.evidence ? { evidence: row.evidence } : {}),
      ...(row.reason ? { reason: row.reason } : {}),
    };
  }
}
