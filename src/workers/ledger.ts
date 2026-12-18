import { createHash } from "node:crypto";
import type { WorkerCommand, WorkerResult } from "./protocol.js";

export type Reservation =
  | { accepted: true; key: string; payloadDigest: string }
  | { accepted: false; reason: "already_reserved" | "idempotency_conflict" };

export interface CommandLedger {
  reserve(command: WorkerCommand): Promise<Reservation>;
  recordResult(key: string, result: WorkerResult): Promise<boolean>;
}

type Entry = {
  payloadDigest: string;
  commandId: string;
  workerId: string;
  actionDigest: string;
  result?: WorkerResult;
};

/**
 * Process-local reference implementation for tests and local development only.
 * It is NOT safe across replicas/restarts. Production requires a durable store
 * with a unique constraint and transactional reservation/result writes.
 */
export class InMemoryCommandLedger implements CommandLedger {
  private readonly entries = new Map<string, Entry>();

  private keyFor(command: WorkerCommand): string {
    return JSON.stringify([command.workerId, command.missionId, command.actionId, command.idempotencyKey]);
  }

  private stablePayloadDigest(command: WorkerCommand): string {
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

  async reserve(command: WorkerCommand): Promise<Reservation> {
    const key = this.keyFor(command);
    const payloadDigest = this.stablePayloadDigest(command);
    const existing = this.entries.get(key);
    if (existing) {
      return existing.payloadDigest === payloadDigest
        ? { accepted: false, reason: "already_reserved" }
        : { accepted: false, reason: "idempotency_conflict" };
    }
    this.entries.set(key, {
      payloadDigest,
      commandId: command.commandId,
      workerId: command.workerId,
      actionDigest: command.actionDigest,
    });
    return { accepted: true, key, payloadDigest };
  }

  async recordResult(key: string, result: WorkerResult): Promise<boolean> {
    const entry = this.entries.get(key);
    if (!entry || entry.result || result.commandId !== entry.commandId ||
        result.workerId !== entry.workerId || result.actionDigest !== entry.actionDigest) return false;
    entry.result = result;
    return true;
  }
}
