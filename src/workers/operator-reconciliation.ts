import type { RecoveryDecision } from "./recovery.js";

export type OperatorResolution =
  | "confirm_not_executed"
  | "confirm_completed"
  | "confirm_failed"
  | "escalate";

export interface OperatorDecisionInput {
  decisionId: string;
  ledgerKey: string;
  commandId: string;
  workerId: string;
  missionId: string;
  actionDigest: string;
  actorId: string;
  resolution: OperatorResolution;
  evidenceDigests: string[];
  rationale: string;
  decidedAt: string;
}

export interface OperatorDecisionValidation {
  valid: boolean;
  reason?: "invalid_identity" | "invalid_resolution" | "invalid_evidence" | "invalid_rationale" | "invalid_timestamp" | "resolution_not_allowed";
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^sha256:[a-f0-9]{64}$/;
const LEDGER_KEY = /^[a-f0-9]{64}$/;
const RESOLUTIONS = new Set<OperatorResolution>([
  "confirm_not_executed", "confirm_completed", "confirm_failed", "escalate",
]);

/**
 * Validates an append-only operator resolution record.
 * This is an audit contract only: it cannot dispatch, retry, or mutate a mission.
 */
export function validateOperatorDecision(
  input: OperatorDecisionInput,
  candidate: {
    ledgerKey: string;
    commandId: string;
    workerId: string;
    missionId: string;
    actionDigest: string;
    decision: RecoveryDecision;
  },
  nowMs = Date.now(),
): OperatorDecisionValidation {
  if (
    !UUID.test(input.decisionId) || !UUID.test(input.commandId) ||
    !UUID.test(input.workerId) || !UUID.test(input.missionId) ||
    !UUID.test(input.actorId) || !LEDGER_KEY.test(input.ledgerKey) ||
    !SHA256.test(input.actionDigest) ||
    input.ledgerKey !== candidate.ledgerKey ||
    input.commandId !== candidate.commandId ||
    input.workerId !== candidate.workerId ||
    input.missionId !== candidate.missionId ||
    input.actionDigest !== candidate.actionDigest
  ) return { valid: false, reason: "invalid_identity" };

  if (!RESOLUTIONS.has(input.resolution)) {
    return { valid: false, reason: "invalid_resolution" };
  }
  // Human reconciliation is permitted only after the recovery policy requests it.
  if (candidate.decision.decision !== "reconcile") {
    return { valid: false, reason: "resolution_not_allowed" };
  }
  if (!Array.isArray(input.evidenceDigests) || input.evidenceDigests.length > 12 ||
      input.evidenceDigests.some((digest) => !SHA256.test(digest)) ||
      new Set(input.evidenceDigests).size !== input.evidenceDigests.length) {
    return { valid: false, reason: "invalid_evidence" };
  }
  if (input.resolution !== "escalate" && input.evidenceDigests.length === 0) {
    return { valid: false, reason: "invalid_evidence" };
  }
  if (typeof input.rationale !== "string" || input.rationale.trim().length < 8 ||
      input.rationale.length > 1000) {
    return { valid: false, reason: "invalid_rationale" };
  }
  const decidedAt = Date.parse(input.decidedAt);
  if (!Number.isSafeInteger(nowMs) || !Number.isFinite(decidedAt) ||
      Math.abs(nowMs - decidedAt) > 5 * 60_000) {
    return { valid: false, reason: "invalid_timestamp" };
  }
  return { valid: true };
}
