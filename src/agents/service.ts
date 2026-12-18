import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Pool } from "pg";

const PAIRING_TTL_MS = 5 * 60_000;
const DEVICE_TOKEN_BYTES = 32;
const OPAQUE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export interface PairingChallenge {
  id: string;
  code: string;
  expiresAt: string;
}

export interface PairedDevice {
  id: string;
  deviceToken: string;
  deviceLabel: string;
  platform: "android";
  createdAt: string;
}

export interface AgentIdentity {
  id: string;
  scopes: string[];
}

function digest(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function boundedText(value: unknown, field: string, max: number): string {
  if (typeof value !== "string" || value.trim().length < 1 || value.length > max) {
    throw new Error(`${field} must be a non-empty string of at most ${max} characters.`);
  }
  return value.trim();
}

export class AgentService {
  constructor(private readonly pool: Pool) {}

  async createPairingChallenge(deviceLabelInput: string): Promise<PairingChallenge> {
    const deviceLabel = boundedText(deviceLabelInput, "deviceLabel", 80);
    const code = randomBytes(32).toString("base64url");
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + PAIRING_TTL_MS).toISOString();
    await this.pool.query(
      `INSERT INTO agent_pairing_challenges (id, code_digest, device_label, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [id, digest(code), deviceLabel, expiresAt],
    );
    return { id, code, expiresAt };
  }

  async pair(input: {
    code: string;
    platform: "android";
    osVersion: string;
    agentVersion: string;
    metadata?: Record<string, unknown>;
  }): Promise<PairedDevice | null> {
    const code = boundedText(input.code, "code", 128);
    if (!OPAQUE_TOKEN_PATTERN.test(code)) return null;
    const osVersion = boundedText(input.osVersion, "osVersion", 40);
    const agentVersion = boundedText(input.agentVersion, "agentVersion", 40);
    const metadata = input.metadata ?? {};
    if (Object.keys(metadata).length > 20) throw new Error("metadata may contain at most 20 properties.");

    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const challenge = await client.query<{ id: string; device_label: string }>(
        `UPDATE agent_pairing_challenges
         SET consumed_at = NOW()
         WHERE code_digest = $1 AND consumed_at IS NULL AND expires_at > NOW()
         RETURNING id, device_label`,
        [digest(code)],
      );
      if (challenge.rowCount !== 1) {
        await client.query("ROLLBACK");
        return null;
      }

      const id = randomUUID();
      const deviceToken = randomBytes(DEVICE_TOKEN_BYTES).toString("base64url");
      await client.query(
        `INSERT INTO agent_devices
          (id, device_label, platform, os_version, agent_version, token_digest, metadata)
         VALUES ($1, $2, 'android', $3, $4, $5, $6::jsonb)`,
        [id, challenge.rows[0]!.device_label, osVersion, agentVersion, digest(deviceToken), JSON.stringify(metadata)],
      );
      await client.query("COMMIT");
      return {
        id,
        deviceToken,
        deviceLabel: challenge.rows[0]!.device_label,
        platform: "android",
        createdAt: new Date().toISOString(),
      };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async authenticate(deviceToken: string): Promise<AgentIdentity | null> {
    if (typeof deviceToken !== "string" || !OPAQUE_TOKEN_PATTERN.test(deviceToken)) return null;
    const result = await this.pool.query<{ id: string; scopes: string[] }>(
      `SELECT id, scopes FROM agent_devices
       WHERE token_digest = $1 AND revoked_at IS NULL`,
      [digest(deviceToken)],
    );
    const row = result.rows[0];
    return row ? { id: row.id, scopes: row.scopes } : null;
  }

  async heartbeat(deviceId: string, agentVersion: string): Promise<boolean> {
    const version = boundedText(agentVersion, "agentVersion", 40);
    const result = await this.pool.query(
      `UPDATE agent_devices
       SET last_seen_at = NOW(), agent_version = $2
       WHERE id = $1 AND revoked_at IS NULL`,
      [deviceId, version],
    );
    return result.rowCount === 1;
  }

  async revoke(deviceId: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE agent_devices SET revoked_at = NOW()
       WHERE id = $1 AND revoked_at IS NULL`,
      [deviceId],
    );
    return result.rowCount === 1;
  }

  async enqueueDiagnostics(deviceId: string): Promise<{ id: string; status: string; expiresAt: string }> {
    const id = randomUUID();
    const expiresAt = new Date(Date.now() + 2 * 60_000).toISOString();
    const result = await this.pool.query(
      `INSERT INTO agent_commands (id, device_id, command_type, payload, expires_at)
       SELECT $1, id, 'device_diagnostics', '{}'::jsonb, $3
       FROM agent_devices WHERE id = $2 AND revoked_at IS NULL
       RETURNING id, status, expires_at`,
      [id, deviceId, expiresAt],
    );
    const row = result.rows[0] as { id: string; status: string; expires_at: Date } | undefined;
    return row ? { id: row.id, status: row.status, expiresAt: row.expires_at.toISOString() } : (() => { throw new Error("agent_not_found_or_revoked"); })();
  }

  async claimNextCommand(deviceId: string): Promise<{ id: string; type: "device_diagnostics"; payload: Record<string, never>; expiresAt: string } | null> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(
        `UPDATE agent_commands SET status = 'expired'
         WHERE device_id = $1 AND status IN ('queued','claimed') AND expires_at <= NOW()`,
        [deviceId],
      );
      // Recover commands abandoned by a process/app interruption. Diagnostics are
      // read-only and bounded; a 60-second lease avoids immediate duplicate claims.
      await client.query(
        `UPDATE agent_commands SET status = 'queued', claimed_at = NULL
         WHERE device_id = $1 AND status = 'claimed'
           AND expires_at > NOW() AND claimed_at < NOW() - INTERVAL '60 seconds'`,
        [deviceId],
      );
      const result = await client.query<{ id: string; command_type: string; payload: Record<string, never>; expires_at: Date }>(
        `SELECT id, command_type, payload, expires_at
         FROM agent_commands
         WHERE device_id = $1 AND status = 'queued' AND expires_at > NOW()
         ORDER BY created_at ASC
         FOR UPDATE SKIP LOCKED LIMIT 1`,
        [deviceId],
      );
      const row = result.rows[0];
      if (!row) { await client.query("COMMIT"); return null; }
      await client.query(
        `UPDATE agent_commands SET status = 'claimed', claimed_at = NOW()
         WHERE id = $1 AND status = 'queued'`,
        [row.id],
      );
      await client.query("COMMIT");
      if (row.command_type !== "device_diagnostics") return null;
      return { id: row.id, type: "device_diagnostics", payload: row.payload, expiresAt: row.expires_at.toISOString() };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async completeCommand(deviceId: string, commandId: string, outcome: "succeeded" | "failed", result: Record<string, unknown>, errorCode?: string): Promise<boolean> {
    const safeResult = JSON.stringify(result);
    if (safeResult.length > 8_000) throw new Error("command result exceeds 8 KB.");
    const resultUpdate = await this.pool.query(
      `UPDATE agent_commands
       SET status = $3, completed_at = NOW(), result = $4::jsonb, error_code = $5
       WHERE id = $1 AND device_id = $2 AND status = 'claimed' AND expires_at > NOW()
         AND EXISTS (SELECT 1 FROM agent_devices WHERE id = $2 AND revoked_at IS NULL)`,
      [commandId, deviceId, outcome, safeResult, errorCode ?? null],
    );
    return resultUpdate.rowCount === 1;
  }

  async listCommands(deviceId?: string): Promise<Array<{ id: string; deviceId: string; commandType: string; status: string; createdAt: string; completedAt: string | null; errorCode: string | null }>> {
    const result = await this.pool.query<{
      id: string; device_id: string; command_type: string; status: string;
      created_at: Date; completed_at: Date | null; error_code: string | null;
    }>(
      `SELECT id, device_id, command_type, status, created_at, completed_at, error_code
       FROM agent_commands
       WHERE ($1::uuid IS NULL OR device_id = $1::uuid)
       ORDER BY created_at DESC LIMIT 100`,
      [deviceId ?? null],
    );
    return result.rows.map(row => ({
      id: row.id, deviceId: row.device_id, commandType: row.command_type, status: row.status,
      createdAt: row.created_at.toISOString(), completedAt: row.completed_at?.toISOString() ?? null,
      errorCode: row.error_code,
    }));
  }

  async listDevices(): Promise<Array<{
    id: string; deviceLabel: string; platform: string; osVersion: string;
    agentVersion: string; createdAt: string; lastSeenAt: string | null; revokedAt: string | null;
  }>> {
    const result = await this.pool.query<{
      id: string; device_label: string; platform: string; os_version: string;
      agent_version: string; created_at: Date; last_seen_at: Date | null; revoked_at: Date | null;
    }>(
      `SELECT id, device_label, platform, os_version, agent_version, created_at, last_seen_at, revoked_at
       FROM agent_devices ORDER BY created_at DESC LIMIT 100`,
    );
    return result.rows.map(row => ({
      id: row.id, deviceLabel: row.device_label, platform: row.platform,
      osVersion: row.os_version, agentVersion: row.agent_version,
      createdAt: row.created_at.toISOString(),
      lastSeenAt: row.last_seen_at?.toISOString() ?? null,
      revokedAt: row.revoked_at?.toISOString() ?? null,
    }));
  }
}
