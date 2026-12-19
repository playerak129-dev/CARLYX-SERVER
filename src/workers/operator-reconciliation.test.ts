import test from "node:test";
import assert from "node:assert/strict";
import { validateOperatorDecision, type OperatorDecisionInput } from "./operator-reconciliation.js";

const candidate = {
  ledgerKey: "a".repeat(64),
  commandId: "123e4567-e89b-42d3-a456-426614174000",
  workerId: "123e4567-e89b-42d3-a456-426614174001",
  missionId: "123e4567-e89b-42d3-a456-426614174002",
  actionDigest: "sha256:" + "b".repeat(64),
  decision: { decision: "reconcile", reason: "stale_without_result" } as const,
};
const valid: OperatorDecisionInput = {
  decisionId: "123e4567-e89b-42d3-a456-426614174003",
  ledgerKey: candidate.ledgerKey,
  commandId: candidate.commandId,
  workerId: candidate.workerId,
  missionId: candidate.missionId,
  actionDigest: candidate.actionDigest,
  actorId: "123e4567-e89b-42d3-a456-426614174004",
  resolution: "confirm_not_executed",
  evidenceDigests: ["sha256:" + "c".repeat(64)],
  rationale: "Worker audit confirms no execution occurred.",
  decidedAt: new Date().toISOString(),
};

test("accepts a fully bound operator decision with evidence digest", () => {
  assert.deepEqual(validateOperatorDecision(valid, candidate), { valid: true });
});

test("rejects identity substitution and missing evidence", () => {
  assert.equal(validateOperatorDecision({ ...valid, missionId: "123e4567-e89b-42d3-a456-426614174099" }, candidate).reason, "invalid_identity");
  assert.equal(validateOperatorDecision({ ...valid, evidenceDigests: [] }, candidate).reason, "invalid_evidence");
});

test("allows escalation without evidence but requires rationale", () => {
  assert.deepEqual(validateOperatorDecision({ ...valid, resolution: "escalate", evidenceDigests: [] }, candidate), { valid: true });
  assert.equal(validateOperatorDecision({ ...valid, resolution: "escalate", evidenceDigests: [], rationale: "short" }, candidate).reason, "invalid_rationale");
});

test("never resolves invalid or already terminal candidates", () => {
  assert.equal(validateOperatorDecision(valid, { ...candidate, decision: { decision: "invalid", reason: "inconsistent_record" } }).reason, "resolution_not_allowed");
  assert.equal(validateOperatorDecision(valid, { ...candidate, decision: { decision: "terminal", outcome: "completed" } }).reason, "resolution_not_allowed");
});

test("rejects duplicate or malformed evidence digests", () => {
  const digest = "sha256:" + "d".repeat(64);
  assert.equal(validateOperatorDecision({ ...valid, evidenceDigests: [digest, digest] }, candidate).reason, "invalid_evidence");
});
