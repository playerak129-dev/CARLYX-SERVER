import {
  isValidEvidenceIdentity,
  mayCompleteAction,
  type EvidenceIdentity,
  type IndependentlyConfirmedEvidence,
} from "./evidence-assurance.js";

export interface DurableCommandIdentityReader {
  /** Reads the immutable command identity from Core's durable command ledger. */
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
  /**
   * Must use a separate Core-controlled browser context, not the executing
   * worker's session, response, DOM, screenshot, or supplied evidence.
   */
  observeNavigation(input: {
    expectedUrl: string;
    identity: EvidenceIdentity;
  }): Promise<IndependentBrowserObservation | null>;
}

export interface CoreBrowserVerifier {
  verifyNavigation(input: {
    identity: EvidenceIdentity;
    expectedUrl: string;
  }): Promise<IndependentlyConfirmedEvidence | null>;
}

const POSTCONDITION_ID = "browser.navigation.url_matches.v1";
const OBSERVER_ID = /^[A-Za-z0-9._:-]{1,128}$/;
const OBSERVATION_REF = /^[A-Za-z0-9._:-]{1,256}$/;

function canonicalNavigationUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password ||
        url.port && url.port !== "443") return null;
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Creates a Core-side verifier. The trusted composition root must supply:
 * (1) a durable ledger reader and (2) an observer backed by an isolated browser
 * session. Neither dependency may be implemented by or forward data from the
 * executing worker. This factory itself does not create that observer.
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
  if (!OBSERVER_ID.test(dependencies.trustedObserverId) ||
      !Number.isSafeInteger(maxAge) || maxAge < 1 || maxAge > 5 * 60_000) {
    throw new Error("core_browser_verifier_configuration_invalid");
  }

  return {
    async verifyNavigation(input) {
      if (!input || !isValidEvidenceIdentity(input.identity)) return null;
      const expectedUrl = canonicalNavigationUrl(input.expectedUrl);
      if (!expectedUrl) return null;

      let durableIdentity: EvidenceIdentity | null;
      try {
        durableIdentity = await dependencies.ledger.read(input.identity);
      } catch {
        return null;
      }
      if (!durableIdentity || !isValidEvidenceIdentity(durableIdentity) ||
          !sameIdentity(durableIdentity, input.identity)) return null;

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
          !OBSERVER_ID.test(observation.observerId) ||
          typeof observation.observationRef !== "string" ||
          !OBSERVATION_REF.test(observation.observationRef) ||
          observation.documentReady !== true) return null;

      const observedUrl = canonicalNavigationUrl(observation.finalUrl);
      if (!observedUrl || observedUrl !== expectedUrl) return null;

      const observedAt = Date.parse(observation.observedAt);
      const currentTime = now();
      if (!Number.isSafeInteger(currentTime) || !Number.isFinite(observedAt) ||
          observedAt > currentTime + 5_000 || currentTime - observedAt > maxAge) return null;

      // The only L2 issuer: it lives in the same module as the private WeakSet
      // completion gate. No worker-facing API can call this path.
      const evidence = Object.freeze({
        level: "L2" as const,
        status: "confirmed" as const,
        source: "independent_observer" as const,
        identity: Object.freeze({ ...input.identity }),
        verifierId: "core-browser-verifier",
        verifierVersion: "1.0.0",
        observationRef: observation.observationRef,
        observedAt: new Date(observedAt).toISOString(),
        postconditionId: POSTCONDITION_ID,
      });
      return registerCoreIssuedEvidence(evidence) ? evidence : null;
    },
  };
}

function sameIdentity(left: EvidenceIdentity, right: EvidenceIdentity): boolean {
  return left.missionId === right.missionId &&
    left.actionId === right.actionId &&
    left.commandId === right.commandId &&
    left.workerId === right.workerId &&
    left.actionDigest === right.actionDigest &&
    left.idempotencyKey === right.idempotencyKey;
}

/** Internal bridge installed by the evidence-assurance module; never worker-callable. */
declare function registerCoreIssuedEvidence(
  evidence: IndependentlyConfirmedEvidence,
): boolean;

/** Exported only for the Core verifier module; still validates through the private issuer. */
export { mayCompleteAction };
