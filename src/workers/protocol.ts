import { createHash } from "node:crypto";

export const WORKER_PROTOCOL_VERSION = 1 as const;
export const MAX_COMMAND_BYTES = 16_384;
export const MAX_RESULT_BYTES = 8_192;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^sha256:[a-f0-9]{64}$/;

export type WorkerCommand = {
  protocolVersion: 1;
  commandId: string;
  workerId: string;
  missionId: string;
  actionId: string;
  actionDigest: string;
  idempotencyKey: string;
  command: string;
  parameters: Record<string, unknown>;
  issuedAt: string;
  expiresAt: string;
  requiredScopes: string[];
};

export type WorkerResult = {
  protocolVersion: 1;
  commandId: string;
  workerId: string;
  actionDigest: string;
  status: "accepted" | "completed" | "failed" | "needs_user";
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  evidence?: { kind: "url" | "sha256" | "text"; value: string };
  errorCode?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function boundedString(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max;
}
function validIso(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 40) return false;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value;
}
function byteLength(value: unknown): number {
  try {
    const encoded = JSON.stringify(value);
    if (typeof encoded !== "string") throw new Error();
    return Buffer.byteLength(encoded, "utf8");
  } catch {
    throw new Error("worker_payload_not_json_serializable");
  }
}
function validateJsonValue(value: unknown, depth = 0, budget = { nodes: 0 }): boolean {
  budget.nodes += 1;
  if (budget.nodes > 512 || depth > 8) return false;
  if (value === null || typeof value === "boolean") return true;
  if (typeof value === "string") return value.length <= 4096;
  if (typeof value === "number") return Number.isFinite(value);
  if (Array.isArray(value)) return value.length <= 100 && value.every(item => validateJsonValue(item, depth + 1, budget));
  if (!isRecord(value) || Object.getPrototypeOf(value) !== Object.prototype) return false;
  const entries = Object.entries(value);
  return entries.length <= 100 && entries.every(([key, item]) =>
    key.length > 0 && key.length <= 100 && !["__proto__", "prototype", "constructor"].includes(key) &&
    validateJsonValue(item, depth + 1, budget));
}

/** Stable JSON encoding: object insertion order cannot alter idempotency digests. */
export function canonicalJsonStringify(value: unknown): string {
  const normalize = (item: unknown): unknown => {
    if (Array.isArray(item)) return item.map(normalize);
    if (isRecord(item)) {
      const output: Record<string, unknown> = {};
      for (const key of Object.keys(item).sort()) output[key] = normalize(item[key]);
      return output;
    }
    return item;
  };
  const encoded = JSON.stringify(normalize(value));
  if (typeof encoded !== "string") throw new Error("worker_payload_not_json_serializable");
  return encoded;
}

/**
 * Digest the authorized action payload, not its selected worker or transport
 * envelope. This keeps one idempotency identity when Core must reselect a worker.
 */
export function stableWorkerPayloadDigest(command: WorkerCommand): string {
  const stablePayload = {
    missionId: command.missionId,
    actionId: command.actionId,
    actionDigest: command.actionDigest,
    command: command.command,
    parameters: command.parameters,
    requiredScopes: [...command.requiredScopes].sort(),
  };
  return "sha256:" + createHash("sha256").update(canonicalJsonStringify(stablePayload)).digest("hex");
}

export function validateWorkerCommand(input: unknown, now = Date.now()): WorkerCommand {
  if (!isRecord(input) || byteLength(input) > MAX_COMMAND_BYTES) throw new Error("worker_command_invalid_size_or_shape");
  const x = input;
  if (x.protocolVersion !== WORKER_PROTOCOL_VERSION) throw new Error("worker_protocol_version_unsupported");
  for (const key of ["commandId", "workerId", "missionId", "actionId"] as const) {
    if (typeof x[key] !== "string" || !UUID.test(x[key] as string)) throw new Error("worker_command_invalid_identifier");
  }
  if (typeof x.actionDigest !== "string" || !SHA256.test(x.actionDigest)) throw new Error("worker_command_invalid_digest");
  // Keep this aligned with the PostgreSQL varchar(128) idempotency column.
  if (!boundedString(x.idempotencyKey, 128) || !boundedString(x.command, 80)) throw new Error("worker_command_invalid_fields");
  if (!isRecord(x.parameters) || !validateJsonValue(x.parameters)) throw new Error("worker_command_invalid_parameters");
  if (!validIso(x.issuedAt) || !validIso(x.expiresAt)) throw new Error("worker_command_invalid_timestamps");
  const issuedAt = Date.parse(x.issuedAt);
  const expiresAt = Date.parse(x.expiresAt);
  if (issuedAt > now + 30_000 || expiresAt <= now || expiresAt <= issuedAt || expiresAt - issuedAt > 120_000) {
    throw new Error("worker_command_expired_or_invalid_window");
  }
  if (!Array.isArray(x.requiredScopes) || x.requiredScopes.length > 16 ||
      !x.requiredScopes.every(scope => boundedString(scope, 80)) ||
      new Set(x.requiredScopes).size !== x.requiredScopes.length) {
    throw new Error("worker_command_invalid_scopes");
  }
  const allowed = new Set(["protocolVersion", "commandId", "workerId", "missionId", "actionId", "actionDigest", "idempotencyKey", "command", "parameters", "issuedAt", "expiresAt", "requiredScopes"]);
  if (Object.keys(x).some(key => !allowed.has(key))) throw new Error("worker_command_unknown_fields");
  return x as WorkerCommand;
}

export function validateWorkerResult(input: unknown, expected: Pick<WorkerCommand, "commandId" | "workerId" | "actionDigest">): WorkerResult {
  if (!isRecord(input) || byteLength(input) > MAX_RESULT_BYTES) throw new Error("worker_result_invalid_size_or_shape");
  const x = input;
  if (x.protocolVersion !== WORKER_PROTOCOL_VERSION) throw new Error("worker_protocol_version_unsupported");
  if (x.commandId !== expected.commandId || x.workerId !== expected.workerId || x.actionDigest !== expected.actionDigest) {
    throw new Error("worker_result_identity_or_digest_mismatch");
  }
  if (!["accepted", "completed", "failed", "needs_user"].includes(String(x.status))) throw new Error("worker_result_invalid_status");
  if (!validIso(x.startedAt) || !validIso(x.finishedAt) || Date.parse(x.finishedAt) < Date.parse(x.startedAt)) {
    throw new Error("worker_result_invalid_timestamps");
  }
  if (!Number.isSafeInteger(x.durationMs) || (x.durationMs as number) < 0 || (x.durationMs as number) > 10 * 60_000) {
    throw new Error("worker_result_invalid_duration");
  }
  if (x.evidence !== undefined) {
    if (!isRecord(x.evidence) || Object.keys(x.evidence).some(key => key !== "kind" && key !== "value") ||
        !["url", "sha256", "text"].includes(String(x.evidence.kind)) ||
        !boundedString(x.evidence.value, x.evidence.kind === "text" ? 4096 : 2048)) {
      throw new Error("worker_result_invalid_evidence");
    }
    if (x.evidence.kind === "sha256" && !SHA256.test(x.evidence.value as string)) throw new Error("worker_result_invalid_evidence");
    if (x.evidence.kind === "url") {
      try { const url = new URL(x.evidence.value as string); if (url.protocol !== "https:" || !url.hostname || url.username || url.password) throw new Error(); }
      catch { throw new Error("worker_result_invalid_evidence"); }
    }
  }
  if (x.errorCode !== undefined && (typeof x.errorCode !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(x.errorCode))) {
    throw new Error("worker_result_invalid_error_code");
  }
  const allowed = new Set(["protocolVersion", "commandId", "workerId", "actionDigest", "status", "startedAt", "finishedAt", "durationMs", "evidence", "errorCode"]);
  if (Object.keys(x).some(key => !allowed.has(key))) throw new Error("worker_result_unknown_fields");
  return x as WorkerResult;
}

export function commandPayloadDigest(command: WorkerCommand): string {
  const normalized = {
    protocolVersion: command.protocolVersion,
    commandId: command.commandId,
    workerId: command.workerId,
    missionId: command.missionId,
    actionId: command.actionId,
    actionDigest: command.actionDigest,
    idempotencyKey: command.idempotencyKey,
    command: command.command,
    parameters: command.parameters,
    issuedAt: command.issuedAt,
    expiresAt: command.expiresAt,
    requiredScopes: [...command.requiredScopes].sort(),
  };
  return "sha256:" + createHash("sha256").update(canonicalJsonStringify(normalized)).digest("hex");
}
