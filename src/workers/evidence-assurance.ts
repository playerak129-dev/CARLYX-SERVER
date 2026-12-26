/**
 * Phase 5F / F1: explicit evidence assurance levels.
 *
 * This module contains the assurance policy and Core-owned verifier orchestration.
 * L2 is issued only after durable identity lookup and a trusted independent observer.
 * The observer and ledger adapters remain injected dependencies, not production wiring.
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
 * when it was issued by createCoreBrowserVerifier after independent observation.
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


export interface DurableCommandIdentityReader {
  read(identity: EvidenceIdentity): Promise<EvidenceIdentity | null>;
}

export interface IndependentBrowserObservation {
  observerId: string;
  observationRef: string;
  observedAt: string;
  finalUrl: string;
  documentReady: boolean;
}

export interface IndependentBrowserObserver {
  /** Must observe through an isolated Core-controlled browser session, never the worker's session. */
  observeNavigation(input: {
    expectedUrl: string;
    identity: EvidenceIdentity;
  }): Promise<IndependentBrowserObservation | null>;
}

export interface BrowserNavigationPostcondition {
  kind: "browser_navigation";
  expectedUrl: string;
  requireDocumentReady: true;
}

export interface CoreBrowserVerifier {
  verifyNavigation(input: {
    identity: EvidenceIdentity;
    expectedUrl: string;
  }): Promise<IndependentlyConfirmedEvidence | null>;
}

const BROWSER_POSTCONDITION_ID = "browser.navigation.url_matches.v1";
const OBSERVER_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const OBSERVATION_REF_PATTERN = /^[A-Za-z0-9._:-]{1,256}$/;

function canonicalNavigationUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password ||
        (url.port !== "" && url.port !== "443")) return null;
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Functional postcondition for the first supported browser action.
 * Navigation is confirmed only when the independent observation reports the
 * exact normalized HTTPS destination and a ready document.
 */
export function evaluateBrowserNavigationPostcondition(
  postcondition: BrowserNavigationPostcondition,
  observation: IndependentBrowserObservation,
): boolean {
  if (!postcondition || postcondition.kind !== "browser_navigation" ||
      postcondition.requireDocumentReady !== true || !observation ||
      observation.documentReady !== true) return false;
  const expected = canonicalNavigationUrl(postcondition.expectedUrl);
  const actual = canonicalNavigationUrl(observation.finalUrl);
  return expected !== null && actual !== null && actual === expected;
}

/**
 * Core-only issuer. The trusted composition root must inject a durable ledger
 * reader and an observer backed by a separate, isolated browser context. This
 * factory does not implement or deploy that observer.
 */
export function createCoreBrowserVerifier(dependencies: {
  ledger: DurableCommandIdentityReader;
  observer: IndependentBrowserObserver;
  trustedObserverId: string;
  now?: () => number;
  maxObservationAgeMs?: number;
}): CoreBrowserVerifier {
  const now = dependencies.now ?? Date.now;
  const maxAge = dependencies.maxObservationAgeMs ?? 30_000;
  if (!OBSERVER_ID_PATTERN.test(dependencies.trustedObserverId) ||
      !Number.isSafeInteger(maxAge) || maxAge < 1 || maxAge > 5 * 60_000) {
    throw new Error("core_browser_verifier_configuration_invalid");
  }

  return {
    async verifyNavigation(input) {
      if (!input || !isValidEvidenceIdentity(input.identity)) return null;
      const postcondition: BrowserNavigationPostcondition = {
        kind: "browser_navigation",
        expectedUrl: input.expectedUrl,
        requireDocumentReady: true,
      };
      const expectedUrl = canonicalNavigationUrl(postcondition.expectedUrl);
      if (!expectedUrl) return null;

      let durableIdentity: EvidenceIdentity | null;
      try {
        durableIdentity = await dependencies.ledger.read(input.identity);
      } catch {
        return null;
      }
      if (!durableIdentity || !isValidEvidenceIdentity(durableIdentity) ||
          !sameEvidenceIdentity(durableIdentity, input.identity)) return null;

      let observation: IndependentBrowserObservation | null;
      try {
        observation = await dependencies.observer.observeNavigation({
          expectedUrl,
          identity: Object.freeze({ ...input.identity }),
        });
      } catch {
        return null;
      }
      if (!observation || observation.observerId !== dependencies.trustedObserverId ||
          !OBSERVER_ID_PATTERN.test(observation.observerId) ||
          typeof observation.observationRef !== "string" ||
          !OBSERVATION_REF_PATTERN.test(observation.observationRef) ||
          !evaluateBrowserNavigationPostcondition(postcondition, observation)) return null;
      const observedAt = Date.parse(observation.observedAt);
      const currentTime = now();
      if (!Number.isSafeInteger(currentTime) || !Number.isFinite(observedAt) ||
          observedAt > currentTime + 5_000 || currentTime - observedAt > maxAge) return null;

      const evidence: IndependentlyConfirmedEvidence = Object.freeze({
        level: "L2",
        status: "confirmed",
        source: "independent_observer",
        identity: Object.freeze({ ...input.identity }),
        verifierId: "core-browser-verifier",
        verifierVersion: "1.0.0",
        observationRef: observation.observationRef,
        observedAt: new Date(observedAt).toISOString(),
        postconditionId: BROWSER_POSTCONDITION_ID,
      });
      coreIssuedL2.add(evidence);
      return evidence;
    },
  };
}
