import test from "node:test";
import assert from "node:assert/strict";
import {
  mayCompleteAction,
  recordIntegrityVerification,
  recordWorkerClaim,
  sameEvidenceIdentity,
  type EvidenceIdentity,
  type IndependentlyConfirmedEvidence,
} from "./evidence-assurance.js";

const identity: EvidenceIdentity = {
  missionId: "123e4567-e89b-42d3-a456-426614174100",
  actionId: "123e4567-e89b-42d3-a456-426614174101",
  commandId: "123e4567-e89b-42d3-a456-426614174102",
  workerId: "123e4567-e89b-42d3-a456-426614174103",
  actionDigest: "sha256:" + "a".repeat(64),
  idempotencyKey: "browser-nav-001",
};
const now = Date.parse("2026-12-26T12:00:00.000Z");
const digest = "sha256:" + "b".repeat(64);

function confirmed(overrides: Partial<IndependentlyConfirmedEvidence> = {}): IndependentlyConfirmedEvidence {
  return {
    level: "L2",
    status: "confirmed",
    source: "independent_observer",
    identity,
    verifierId: "core-browser-observer",
    verifierVersion: "1.0.0",
    observationRef: "observation:123",
    observedAt: new Date(now - 1_000).toISOString(),
    postconditionId: "browser.final-url-matches",
    ...overrides,
  };
}

test("worker claim is always L0 and cannot complete an action", () => {
  const claim = recordWorkerClaim(identity);
  assert.equal(claim.level, "L0");
  assert.equal(claim.status, "unconfirmed");
  assert.equal(mayCompleteAction(claim, identity, now), false);
});

test("valid provenance integrity is L1 and cannot complete an action", () => {
  const result = recordIntegrityVerification(identity, identity, [digest]);
  assert.equal(result.level, "L1");
  assert.equal(result.status, "unconfirmed");
  assert.equal(mayCompleteAction(result, identity, now), false);
});

test("integrity verification rejects an identity substitution", () => {
  const result = recordIntegrityVerification(
    { ...identity, commandId: "123e4567-e89b-42d3-a456-426614174199" },
    identity,
    [digest],
  );
  assert.deepEqual(result, { level: "L1", status: "rejected", reason: "identity_mismatch" });
});

test("integrity verification rejects empty, malformed, and duplicate digests", () => {
  assert.equal(recordIntegrityVerification(identity, identity, []).status, "rejected");
  assert.equal(recordIntegrityVerification(identity, identity, ["bad"]).status, "rejected");
  assert.equal(recordIntegrityVerification(identity, identity, [digest, digest]).status, "rejected");
});

test("full identity comparison includes all six identity fields", () => {
  assert.equal(sameEvidenceIdentity(identity, { ...identity }), true);
  assert.equal(sameEvidenceIdentity(identity, { ...identity, idempotencyKey: "other-key" }), false);
  assert.equal(sameEvidenceIdentity(identity, { ...identity, actionDigest: "sha256:" + "c".repeat(64) }), false);
});

test("only fresh L2 independent confirmation with matching identity can complete", () => {
  assert.equal(mayCompleteAction(confirmed(), identity, now), true);
  assert.equal(mayCompleteAction(confirmed({ observedAt: new Date(now - 31_000).toISOString() }), identity, now), false);
  assert.equal(mayCompleteAction(confirmed({ observedAt: new Date(now + 6_000).toISOString() }), identity, now), false);
  assert.equal(mayCompleteAction(confirmed({ identity: { ...identity, missionId: "123e4567-e89b-42d3-a456-426614174199" } }), identity, now), false);
});

test("L2 is rejected without a real observer identity or functional postcondition", () => {
  assert.equal(mayCompleteAction(confirmed({ verifierId: "" }), identity, now), false);
  assert.equal(mayCompleteAction(confirmed({ observationRef: "" }), identity, now), false);
  assert.equal(mayCompleteAction(confirmed({ postconditionId: "" }), identity, now), false);
});

test("invalid completion-gate time policy fails closed", () => {
  assert.equal(mayCompleteAction(confirmed(), identity, Number.NaN), false);
  assert.equal(mayCompleteAction(confirmed(), identity, now, 0), false);
  assert.equal(mayCompleteAction(confirmed(), identity, now, 5 * 60_000 + 1), false);
});
