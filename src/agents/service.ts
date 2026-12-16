import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Pool } from "pg";

const PAIRING_TTL_MS = 5 * 60_000;
const DEVICE_TOKEN_BYTES = 32;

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
    if (typeof deviceToken !== "string" || deviceToken.length < 32 || deviceToken.length > 128) return null;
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
