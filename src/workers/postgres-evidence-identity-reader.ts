import type { Pool } from "pg";
import {
  isValidEvidenceIdentity,
  type DurableCommandIdentityReader,
  type EvidenceIdentity,
} from "./evidence-assurance.js";

interface IdentityRow {
  mission_id: string;
  action_id: string;
  command_id: string;
  worker_id: string;
  action_digest: string;
  idempotency_key: string;
}

/**
 * Read-only adapter over the authoritative worker command ledger.
 * Lookup is by command_id only; the returned six-field tuple is compared by
 * createCoreBrowserVerifier against the caller's requested identity.
 * This adapter never trusts caller-supplied fields as SQL filters and never
 * creates or mutates ledger records.
 */
export class PostgresDurableCommandIdentityReader implements DurableCommandIdentityReader {
  constructor(private readonly pool: Pool) {}

  async read(requested: EvidenceIdentity): Promise<EvidenceIdentity | null> {
    if (!isValidEvidenceIdentity(requested)) return null;

    const result = await this.pool.query<IdentityRow>(
      `SELECT mission_id, action_id, command_id, worker_id, action_digest, idempotency_key
       FROM carlyx_worker_command_ledger
       WHERE command_id = $1
       LIMIT 2`,
      [requested.commandId],
    );

    if (result.rowCount !== 1 || !result.rows[0]) return null;
    const row = result.rows[0];
    const identity: EvidenceIdentity = {
      missionId: row.mission_id,
      actionId: row.action_id,
      commandId: row.command_id,
      workerId: row.worker_id,
      actionDigest: row.action_digest,
      idempotencyKey: row.idempotency_key,
    };
    return isValidEvidenceIdentity(identity) ? Object.freeze(identity) : null;
  }
}
