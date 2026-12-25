import { randomUUID } from "node:crypto";
import type { EnvironmentKind } from "../adapters/types.js";
import { isCoreAuthorizationProofValid } from "../engine/authorization-capability.js";
import { selectWorkerTarget, type RegisteredWorker } from "./registry.js";
import { validateWorkerCommand, type WorkerCommand } from "./protocol.js";

const COMMAND_SCOPE: Record<string, string> = {
  "browser.extract_text": "browser.read",
  "android.device_diagnostics": "android.diagnostics",
};

export interface CoreAuthorizedAction {
  /** Opaque capability minted by trusted Core after policy and approval checks. */
  authorizationProof: object;
  missionId: string;
  actionId: string;
  actionDigest: string;
  idempotencyKey: string;
  environment: EnvironmentKind;
  command: "browser.extract_text" | "android.device_diagnostics";
  parameters: Record<string, unknown>;
}

export type DispatchDecision =
  | { dispatchable: true; worker: RegisteredWorker; command: WorkerCommand }
  | { dispatchable: false; reason: "action_not_authorized" | "command_not_supported" | "environment_mismatch" | "no_matching_worker" | "worker_not_healthy" | "missing_scope" };

/**
 * Pure Core-side dispatch preparation. It does not perform network I/O or execute
 * the command. A structural object or planner output cannot satisfy the
 * authorization check: the proof must be an object issued by trusted Core.
 */
export function prepareWorkerDispatch(
  action: CoreAuthorizedAction,
  workers: readonly RegisteredWorker[],
  now = Date.now(),
  ttlMs = 60_000,
): DispatchDecision {
  if (!action || !isCoreAuthorizationProofValid(action.authorizationProof, {
    missionId: action.missionId,
    actionId: action.actionId,
    actionDigest: action.actionDigest,
    idempotencyKey: action.idempotencyKey,
  })) {
    return { dispatchable: false, reason: "action_not_authorized" };
  }
  const scope = COMMAND_SCOPE[action.command];
  if (!scope) return { dispatchable: false, reason: "command_not_supported" };
  if ((action.command === "browser.extract_text" && action.environment !== "browser") ||
      (action.command === "android.device_diagnostics" && action.environment !== "android_device" &&
       action.environment !== "android_emulator" && action.environment !== "android_virtual")) {
    return { dispatchable: false, reason: "environment_mismatch" };
  }
  if (!Number.isSafeInteger(ttlMs) || ttlMs < 1_000 || ttlMs > 120_000) {
    throw new Error("worker_dispatch_invalid_ttl");
  }
  const selection = selectWorkerTarget(workers, {
    environment: action.environment,
    requiredScopes: [scope],
  }, now);
  if (!selection.selected) return { dispatchable: false, reason: selection.reason };

  const command: WorkerCommand = {
    protocolVersion: 1,
    commandId: randomUUID(),
    workerId: selection.worker.id,
    missionId: action.missionId,
    actionId: action.actionId,
    actionDigest: action.actionDigest,
    idempotencyKey: action.idempotencyKey,
    command: action.command,
    parameters: action.parameters,
    issuedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + ttlMs).toISOString(),
    requiredScopes: [scope],
  };
  return {
    dispatchable: true,
    worker: selection.worker,
    command: validateWorkerCommand(command, now),
  };
}
