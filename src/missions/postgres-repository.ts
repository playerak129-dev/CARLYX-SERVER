import type { Pool, PoolClient } from "pg";
import type { ApprovalRepository, ChangeMissionStatusInput, CreateMissionInput, MissionRepository } from "./repository.js";
import type { Mission, MissionEvent, MissionStatus, MissionStep } from "./types.js";

type MissionRow = {
  id: string; goal: string; status: MissionStatus; approval_required: boolean;
  approval_granted_at: Date | string | null; created_at: Date | string;
  updated_at: Date | string; version: number; metadata?: Record<string, unknown>;
};
type StepRow = { id: string; title: string; status: MissionStep["status"]; attempts: number };

const iso = (value: Date | string): string => new Date(value).toISOString();
function mapMission(row: MissionRow, steps: MissionStep[] = []): Mission {
  return {
    id: row.id, goal: row.goal, status: row.status, approvalRequired: row.approval_required,
    approvalGranted: row.approval_granted_at !== null, steps,
    createdAt: iso(row.created_at), updatedAt: iso(row.updated_at), version: row.version,
    metadata: row.metadata ?? {},
  };
}
function mapStep(row: StepRow): MissionStep {
  return { id: row.id, title: row.title, status: row.status, attempts: row.attempts };
}
function mapEvent(row: Record<string, unknown>): MissionEvent {
  return {
    id: String(row.id), missionId: String(row.mission_id),
    type: row.event_type as MissionEvent["type"],
    ...(row.from_status ? { fromStatus: row.from_status as MissionStatus } : {}),
    toStatus: row.to_status as MissionStatus, occurredAt: iso(row.occurred_at as Date | string),
    ...(row.reason ? { reason: String(row.reason) } : {}),
    actorType: row.actor_type as MissionEvent["actorType"],
    ...(row.actor_id ? { actorId: String(row.actor_id) } : {}),
  };
}
async function loadSteps(client: Pool | PoolClient, missionId: string): Promise<MissionStep[]> {
  const result = await client.query<StepRow>(
    "SELECT id, title, status, attempts FROM mission_steps WHERE mission_id = $1 ORDER BY position ASC", [missionId],
  );
  return result.rows.map(mapStep);
}
async function insertEvent(client: PoolClient, event: MissionEvent): Promise<void> {
  await client.query(
    `INSERT INTO mission_events (id, mission_id, event_type, from_status, to_status, reason, actor_type, actor_id, occurred_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [event.id, event.missionId, event.type, event.fromStatus ?? null, event.toStatus,
      event.reason ?? null, event.actorType, event.actorId ?? null, event.occurredAt],
  );
}
function encodeCursor(createdAt: string, id: string): string {
  return Buffer.from(JSON.stringify({ createdAt, id })).toString("base64url");
}
function decodeCursor(cursor: string): { createdAt: string; id: string } {
  try {
    const value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as { createdAt?: unknown; id?: unknown };
    if (typeof value.createdAt !== "string" || typeof value.id !== "string") throw new Error();
    return { createdAt: value.createdAt, id: value.id };
  } catch { throw new Error("Invalid mission cursor."); }
}

export class PostgresMissionRepository implements MissionRepository, ApprovalRepository {
  constructor(private readonly pool: Pool) {}

  async createWithEvent(input: CreateMissionInput & { event: MissionEvent }): Promise<Mission> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const inserted = await client.query<MissionRow>(
        `INSERT INTO missions (id, goal, approval_required, metadata, created_at, updated_at)
         VALUES ($1,$2,$3,$4::jsonb,$5,$5)
         RETURNING id, goal, status, approval_required, approval_granted_at, metadata, created_at, updated_at, version`,
        [input.id, input.goal, input.approvalRequired, JSON.stringify(input.metadata ?? {}), input.createdAt],
      );
      await insertEvent(client, input.event);
      await client.query("COMMIT");
      return mapMission(inserted.rows[0]!);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }

  async findById(id: string): Promise<Mission | null> {
    const result = await this.pool.query<MissionRow>(
      "SELECT id, goal, status, approval_required, approval_granted_at, metadata, created_at, updated_at, version FROM missions WHERE id = $1", [id],
    );
    const row = result.rows[0];
    return row ? mapMission(row, await loadSteps(this.pool, id)) : null;
  }

  async list(input: { limit: number; cursor?: string; status?: MissionStatus }): Promise<{ items: Mission[]; nextCursor?: string }> {
    const limit = Math.min(100, Math.max(1, Math.trunc(input.limit)));
    const values: unknown[] = [];
    const clauses: string[] = [];
    if (input.status) { values.push(input.status); clauses.push(`status = $${values.length}`); }
    if (input.cursor) {
      const cursor = decodeCursor(input.cursor);
      values.push(cursor.createdAt, cursor.id);
      clauses.push(`(created_at, id) < ($${values.length - 1}::timestamptz, $${values.length}::uuid)`);
    }
    values.push(limit + 1);
    const result = await this.pool.query<MissionRow>(
      `SELECT id, goal, status, approval_required, approval_granted_at, metadata, created_at, updated_at, version
       FROM missions ${clauses.length ? "WHERE " + clauses.join(" AND ") : ""}
       ORDER BY created_at DESC, id DESC LIMIT $${values.length}`, values,
    );
    const hasMore = result.rows.length > limit;
    const rows = result.rows.slice(0, limit);
    const items = await Promise.all(rows.map(async row => mapMission(row, await loadSteps(this.pool, row.id))));
    const last = rows.at(-1);
    return {
      items,
      ...(hasMore && last ? { nextCursor: encodeCursor(iso(last.created_at), last.id) } : {}),
    };
  }

  async changeStatus(input: ChangeMissionStatusInput): Promise<Mission> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      if (input.toStatus === "running" && input.approvalActionDigest) {
        const approval = await client.query(
          `UPDATE mission_approvals SET consumed_at = NOW()
           WHERE id = (
             SELECT id FROM mission_approvals
             WHERE mission_id = $1 AND action_digest = $2 AND decision = 'approved'
               AND consumed_at IS NULL AND expires_at > NOW()
             ORDER BY decided_at DESC LIMIT 1 FOR UPDATE
           ) RETURNING id`,
          [input.missionId, input.approvalActionDigest],
        );
        if (approval.rowCount !== 1) throw new Error("Approval is missing, expired, or already consumed.");
        await client.query("UPDATE missions SET approval_granted_at = NOW() WHERE id = $1", [input.missionId]);
      }
      const updated = await client.query<MissionRow>(
        `UPDATE missions SET status = $1, updated_at = NOW(), version = version + 1
         WHERE id = $2 AND version = $3 AND status = $4
         RETURNING id, goal, status, approval_required, approval_granted_at, metadata, created_at, updated_at, version`,
        [input.toStatus, input.missionId, input.expectedVersion, input.fromStatus],
      );
      if (updated.rowCount !== 1) throw new Error("Mission changed concurrently; reload before retrying.");
      await insertEvent(client, input.event);
      const steps = await loadSteps(client, input.missionId);
      await client.query("COMMIT");
      return mapMission(updated.rows[0]!, steps);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }

  async replaceSteps(missionId: string, steps: MissionStep[]): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("DELETE FROM mission_steps WHERE mission_id = $1", [missionId]);
      for (const [position, step] of steps.entries()) {
        await client.query(
          `INSERT INTO mission_steps (id, mission_id, position, title, status, attempts)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [step.id, missionId, position, step.title, step.status, step.attempts],
        );
      }
      await client.query("UPDATE missions SET updated_at = NOW(), version = version + 1 WHERE id = $1", [missionId]);
      await client.query("COMMIT");
    } catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  }

  async appendEvent(event: MissionEvent): Promise<void> {
    const client = await this.pool.connect();
    try { await client.query("BEGIN"); await insertEvent(client, event); await client.query("COMMIT"); }
    catch (error) { await client.query("ROLLBACK"); throw error; }
    finally { client.release(); }
  }

  async listEvents(missionId: string, limit: number): Promise<MissionEvent[]> {
    const result = await this.pool.query(
      `SELECT id, mission_id, event_type, from_status, to_status, reason, actor_type, actor_id, occurred_at
       FROM mission_events WHERE mission_id = $1 ORDER BY occurred_at DESC, id DESC LIMIT $2`,
      [missionId, Math.min(500, Math.max(1, Math.trunc(limit)))],
    );
    return result.rows.map(mapEvent);
  }

  async recordDecision(input: { id: string; missionId: string; actionDigest: string; decision: "approved" | "rejected"; decidedBy: string; expiresAt: string }): Promise<void> {
    await this.pool.query(
      `INSERT INTO mission_approvals (id, mission_id, action_digest, decision, decided_by, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [input.id, input.missionId, input.actionDigest, input.decision, input.decidedBy, input.expiresAt],
    );
  }

  async isApproved(input: { missionId: string; actionDigest: string; now: string }): Promise<boolean> {
    const result = await this.pool.query(
      `SELECT 1 FROM mission_approvals
       WHERE mission_id = $1 AND action_digest = $2 AND decision = 'approved'
         AND consumed_at IS NULL AND expires_at > $3
       LIMIT 1`,
      [input.missionId, input.actionDigest, input.now],
    );
    return result.rowCount === 1;
  }
}
