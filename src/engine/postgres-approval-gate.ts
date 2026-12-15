import type { Pool } from "pg";
import type { ApprovalGate } from "./contracts.js";
export class PostgresApprovalGate implements ApprovalGate {
  constructor(private readonly pool: Pool) {}
  async consume(input: { missionId: string; actionDigest: string }): Promise<{ approved: boolean; approvalId?: string }> {
    const result = await this.pool.query(
      `UPDATE mission_approvals SET consumed_at = NOW()
       WHERE id = (
         SELECT id FROM mission_approvals
         WHERE mission_id = $1 AND action_digest = $2 AND decision = 'approved'
           AND consumed_at IS NULL AND (expires_at IS NULL OR expires_at > NOW())
         ORDER BY decided_at DESC LIMIT 1 FOR UPDATE SKIP LOCKED
       ) RETURNING id`,
      [input.missionId, input.actionDigest],
    );
    const id = result.rows[0]?.id as string | undefined;
    return id ? { approved: true, approvalId: id } : { approved: false };
  }
}
