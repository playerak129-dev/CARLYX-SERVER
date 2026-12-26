/**
 * Phase 5F / F1: explicit evidence assurance levels.
 *
 * This module is a policy contract, not an independent verifier. L2 must only be
 * produced by the future Core-owned independent verification implementation.
 * Worker-provided values must never be promoted to L2 by this module.
 */
export type EvidenceAssuranceLevel = "L0" | "L1" | "L2";

export interface EvidenceIdentity {
  missionId: string;
  actionId: string;
  commandId: string;
  workerId: string;
  actionDigest: string;
  idempotencyKey: string;
}

export interface WorkerDeclaredEvidence {
  level: "L0";
  status: "unconfirmed";
  source: "executing_worker";
  identity: EvidenceIdentity;
  reason: "worker_claim_only";
}

export interface IntegrityVerifiedEvidence {
  level: "L1";
  status: "unconfirmed";
  source: "provenance_integrity";
  identity: EvidenceIdentity;
  verifiedDigests: readonly string[];
  reason: "integrity_does_not_prove_outcome";
}

export interface IndependentlyConfirmedEvidence {
  level: "L2";
  status: "confirmed";
  source: "independent_observer";
  identity: EvidenceIdentity;
  verifierId: string;
  verifierVersion: string;
  observationRef: string;
  observedAt: string;
  postconditionId: string;
}

export interface RejectedEvidence {
  level: EvidenceAssuranceLevel;
  status: "rejected";
  reason:
    | "invalid_identity"
    | "identity_mismatch"
    | "invalid_independent_confirmation"
    | "functional_postcondition_failed";
}

export type EvidenceAssurance =
  | WorkerDeclaredEvidence
  | IntegrityVerifiedEvidence
  | IndependentlyConfirmedEvidence
  | RejectedEvidence;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^sha256:[a-f0-9]{64}$/;

// Intentionally empty in F1: no production verifier exists yet. No public issuer
// is exposed, so a structurally valid or worker-forged L2 object is never trusted.
const coreIssuedL2 = new WeakSet<object>();

export function isValidEvidenceIdentity(value: unknown): value is EvidenceIdentity {
  if (!value || typeof value !== "object") return false;
  const identity = value as Record<string, unknown>;
  return typeof identity.missionId === "string" && UUID.test(identity.missionId) &&
    typeof identity.actionId === "string" && UUID.test(identity.actionId) &&
    typeof identity.commandId === "string" && UUID.test(identity.commandId) &&
    typeof identity.workerId === "string" && UUID.test(identity.workerId) &&
    typeof identity.actionDigest === "string" && SHA256.test(identity.actionDigest) &&
    typeof identity.idempotencyKey === "string" &&
    /^[A-Za-z0-9._:-]{1,128}$/.test(identity.idempotencyKey);
}

export function sameEvidenceIdentity(left: EvidenceIdentity, right: EvidenceIdentity): boolean {
  return left.missionId === right.missionId &&
    left.actionId === right.actionId &&
    left.commandId === right.commandId &&
    left.workerId === right.workerId &&
    left.actionDigest === right.actionDigest &&
    left.idempotencyKey === right.idempotencyKey;
}

/** Normalize a worker response. It can only ever produce L0. */
export function recordWorkerClaim(identity: EvidenceIdentity): WorkerDeclaredEvidence | RejectedEvidence {
  if (!isValidEvidenceIdentity(identity)) {
    return { level: "L0", status: "rejected", reason: "invalid_identity" };
  }
  return {
    level: "L0",
    status: "unconfirmed",
    source: "executing_worker",
    identity: { ...identity },
    reason: "worker_claim_only",
  };
}

/** Record successful provenance checks. This can only ever produce L1. */
export function recordIntegrityVerification(
  identity: EvidenceIdentity,
  expectedIdentity: EvidenceIdentity,
  verifiedDigests: readonly string[],
): IntegrityVerifiedEvidence | RejectedEvidence {
  if (!isValidEvidenceIdentity(identity) || !isValidEvidenceIdentity(expectedIdentity)) {
    return { level: "L1", status: "rejected", reason: "invalid_identity" };
  }
  if (!sameEvidenceIdentity(identity, expectedIdentity)) {
    return { level: "L1", status: "rejected", reason: "identity_mismatch" };
  }
  if (!Array.isArray(verifiedDigests) || verifiedDigests.length < 1 ||
      verifiedDigests.some((digest) => typeof digest !== "string" || !SHA256.test(digest)) ||
      new Set(verifiedDigests).size !== verifiedDigests.length) {
    return { level: "L1", status: "rejected", reason: "invalid_independent_confirmation" };
  }
  return {
    level: "L1",
    status: "unconfirmed",
    source: "provenance_integrity",
    identity: { ...identity },
    verifiedDigests: [...verifiedDigests],
    reason: "integrity_does_not_prove_outcome",
  };
}

/**
 * Completion gate. L0 and L1 are deliberately non-terminal. L2 is accepted only
 * when it carries an independent observer and a concrete functional postcondition.
 * The future verifier must be the sole producer of L2 values.
 */
export function mayCompleteAction(
  evidence: EvidenceAssurance,
  expectedIdentity: EvidenceIdentity,
  nowMs = Date.now(),
  maxObservationAgeMs = 30_000,
): boolean {
  if (!evidence || evidence.level !== "L2" || evidence.status !== "confirmed" ||
      evidence.source !== "independent_observer" || !coreIssuedL2.has(evidence)) return false;
  if (!isValidEvidenceIdentity(expectedIdentity) ||
      !isValidEvidenceIdentity(evidence.identity) ||
      !sameEvidenceIdentity(evidence.identity, expectedIdentity)) return false;
  if (typeof evidence.verifierId !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(evidence.verifierId) ||
      typeof evidence.verifierVersion !== "string" || !/^[A-Za-z0-9._:-]{1,64}$/.test(evidence.verifierVersion) ||
      typeof evidence.observationRef !== "string" || !/^[A-Za-z0-9._:-]{1,256}$/.test(evidence.observationRef) ||
      typeof evidence.postconditionId !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(evidence.postconditionId)) return false;
  const observedAt = Date.parse(evidence.observedAt);
  if (!Number.isSafeInteger(nowMs) || !Number.isSafeInteger(maxObservationAgeMs) ||
      maxObservationAgeMs < 1 || maxObservationAgeMs > 5 * 60_000 ||
      !Number.isFinite(observedAt) || observedAt > nowMs + 5_000 ||
      nowMs - observedAt > maxObservationAgeMs) return false;
  return true;
}
