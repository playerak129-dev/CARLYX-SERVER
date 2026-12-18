import type { LedgerStatus, RecoveryDecision } from "./recovery.js";
import { verifyEvidenceArtifacts, type EvidenceArtifact } from "./evidence-verification.js";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^sha256:[a-f0-9]{64}$/;
export interface ResumeApproval { approvalId: string; actorId: string; actionDigest: string; approvedAt: string; expiresAt: string; }
export interface ResumeGateInput {
  nowMs: number; authenticatedOperatorId: string;
  ledger: { ledgerKey: string; commandId: string; workerId: string; missionId: string; status: LedgerStatus;
    actionDigest: string; commandPayloadDigest: string; idempotencyConflict: boolean; approvalIdAlreadyUsed: boolean; };
  recovery: RecoveryDecision;
  reconciliation: { resolution: string; actorId: string; ledgerKey: string; commandId: string; workerId: string;
    missionId: string; actionDigest: string; evidenceDigests: string[]; };
  evidenceArtifacts: EvidenceArtifact[];
  proposedResume: { actionDigest: string; originalCommandDigest: string; commandPayloadDigest: string; };
  approval?: ResumeApproval;
}
export type ResumeGateResult =
  | { status: "blocked"; reason: string; dispatchAllowed: false }
  | { status: "ready_for_approval"; resumeActionDigest: string; dispatchAllowed: false }
  | { status: "proposal"; resumeActionDigest: string; approvalId: string; dispatchAllowed: false };
/** Pure gate only. Even valid approval produces a proposal; dispatch remains separate. */
export function evaluateResumeGate(input: ResumeGateInput): ResumeGateResult {
  const block = (reason: string): ResumeGateResult => ({ status: "blocked", reason, dispatchAllowed: false });
  if (!Number.isSafeInteger(input.nowMs) || !UUID.test(input.authenticatedOperatorId)) return block("invalid_operator_or_clock");
  const { ledger, reconciliation, proposedResume } = input;
  if (ledger.status !== "reserved" && ledger.status !== "accepted") return block("ledger_not_resumable");
  if (input.recovery.decision !== "reconcile") return block("candidate_not_reconcilable");
  if (reconciliation.resolution !== "confirm_not_executed") return block("resolution_not_confirm_not_executed");
  if (reconciliation.actorId !== input.authenticatedOperatorId) return block("operator_identity_mismatch");
  if (reconciliation.ledgerKey !== ledger.ledgerKey || reconciliation.commandId !== ledger.commandId ||
      reconciliation.workerId !== ledger.workerId || reconciliation.missionId !== ledger.missionId ||
      reconciliation.actionDigest !== ledger.actionDigest) return block("reconciliation_identity_mismatch");
  if (!SHA256.test(ledger.actionDigest) || !SHA256.test(ledger.commandPayloadDigest) ||
      proposedResume.actionDigest !== ledger.actionDigest ||
      proposedResume.originalCommandDigest !== ledger.commandPayloadDigest ||
      proposedResume.commandPayloadDigest !== ledger.commandPayloadDigest) return block("original_action_or_payload_changed");
  if (ledger.idempotencyConflict) return block("idempotency_conflict");
  if (ledger.approvalIdAlreadyUsed) return block("approval_already_consumed");
  const evidence = verifyEvidenceArtifacts(reconciliation.evidenceDigests, input.evidenceArtifacts);
  if (!evidence.valid) return block("evidence_" + evidence.reason);
  const resumeActionDigest = ledger.actionDigest;
  if (!input.approval) return { status: "ready_for_approval", resumeActionDigest, dispatchAllowed: false };
  const approval = input.approval;
  if (!UUID.test(approval.approvalId) || !UUID.test(approval.actorId) || approval.actorId !== input.authenticatedOperatorId)
    return block("approval_actor_mismatch");
  if (approval.actionDigest !== resumeActionDigest) return block("approval_action_digest_mismatch");
  const approvedAt = Date.parse(approval.approvedAt); const expiresAt = Date.parse(approval.expiresAt);
  if (!Number.isFinite(approvedAt) || !Number.isFinite(expiresAt) || approvedAt > input.nowMs + 30_000 ||
      approvedAt < input.nowMs - 5 * 60_000 || expiresAt <= input.nowMs || expiresAt <= approvedAt ||
      expiresAt - approvedAt > 5 * 60_000) return block("approval_expired_or_invalid_window");
  return { status: "proposal", resumeActionDigest, approvalId: approval.approvalId, dispatchAllowed: false };
}
