import { verifyEvidenceProvenance, type ExpectedProvenanceArtifact, type ProvenanceContext } from "./evidence-provenance.js";
import type { ReadEvidenceResult } from "./postgres-evidence-store.js";
import type { IssueResumeApprovalResult } from "./postgres-resume-approval.js";

export interface ProvenanceEvidenceReader {
  read(input: { artifactId: string; decisionId: string; actorId: string }): Promise<ReadEvidenceResult>;
}
export interface DurableApprovalIssuer {
  issue(input: {
    approvalId: string; ledgerKey: string; decisionId: string; actorId: string;
    commandId: string; workerId: string; missionId: string;
    actionDigest: string; payloadDigest: string; verifiedEvidenceDigests: string[];
    issuedAt: string; expiresAt: string;
  }): Promise<IssueResumeApprovalResult>;
}
export interface ProvenanceApprovalInput {
  context: ProvenanceContext;
  expected: readonly ExpectedProvenanceArtifact[];
  artifactIds: readonly string[];
  approvalId: string;
  payloadDigest: string;
  issuedAt: string;
  expiresAt: string;
  nowMs?: number;
}
export type ProvenanceApprovalResult =
  | { issued: true; approvalId: string; expiresAt: string; verifiedEvidenceDigests: string[] }
  | { issued: false; reason: "invalid_input" | "unsupported_resolution" | "evidence_unavailable" |
      "provenance_rejected" | "approval_rejected"; detail?: string };

/**
 * Core-only composition boundary: load immutable stored evidence, verify its provenance,
 * then ask the durable store to issue a one-time approval. This never dispatches or resumes.
 */
export async function issueApprovalFromVerifiedProvenance(
  input: ProvenanceApprovalInput,
  evidenceStore: ProvenanceEvidenceReader,
  approvalStore: DurableApprovalIssuer,
): Promise<ProvenanceApprovalResult> {
  if (!input || !input.context || !input.context.ledger || !Array.isArray(input.expected) ||
      !Array.isArray(input.artifactIds)) return { issued: false, reason: "invalid_input" };
  const nowMs = input.nowMs ?? Date.now();
  const issuedAt = Date.parse(input.issuedAt);
  const expiresAt = Date.parse(input.expiresAt);
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!Number.isSafeInteger(nowMs) || !Number.isFinite(issuedAt) || !Number.isFinite(expiresAt) ||
      issuedAt > nowMs + 30_000 || issuedAt < nowMs - 30_000 ||
      expiresAt <= nowMs || expiresAt <= issuedAt || expiresAt - issuedAt > 5 * 60_000 ||
      !uuid.test(input.approvalId) || !uuid.test(input.context.decisionId) || !uuid.test(input.context.actorId) ||
      !/^[a-f0-9]{64}$/i.test(input.context.ledger.ledgerKey) || !uuid.test(input.context.ledger.commandId) ||
      !uuid.test(input.context.ledger.workerId) || !uuid.test(input.context.ledger.missionId) ||
      !/^sha256:[a-f0-9]{64}$/.test(input.context.ledger.actionDigest) ||
      !/^sha256:[a-f0-9]{64}$/.test(input.payloadDigest) ||
      input.artifactIds.length < 1 || input.artifactIds.length > 12 ||
      input.artifactIds.some((id) => typeof id !== "string" || !uuid.test(id)) ||
      new Set(input.artifactIds).size !== input.artifactIds.length ||
      input.artifactIds.length !== input.expected.length) return { issued: false, reason: "invalid_input" };
  if (input.context.resolution !== "confirm_not_executed") {
    return { issued: false, reason: "unsupported_resolution" };
  }

  const artifacts = [];
  for (const artifactId of input.artifactIds) {
    const read = await evidenceStore.read({
      artifactId, decisionId: input.context.decisionId, actorId: input.context.actorId,
    });
    if (!read.found) return { issued: false, reason: "evidence_unavailable", detail: read.reason };
    artifacts.push({
      artifactId: read.artifactId, decisionId: read.decisionId, actorId: read.actorId,
      sourceKind: read.sourceKind, sourceRef: read.sourceRef, digest: read.digest,
      content: read.content, createdAt: read.createdAt,
    });
  }

  const provenance = verifyEvidenceProvenance(input.context, input.expected, artifacts, nowMs);
  if (!provenance.valid) return { issued: false, reason: "provenance_rejected", detail: provenance.reason };

  const issued = await approvalStore.issue({
    approvalId: input.approvalId, ledgerKey: input.context.ledger.ledgerKey,
    decisionId: input.context.decisionId, actorId: input.context.actorId,
    commandId: input.context.ledger.commandId, workerId: input.context.ledger.workerId,
    missionId: input.context.ledger.missionId,
    actionDigest: input.context.ledger.actionDigest, payloadDigest: input.payloadDigest,
    verifiedEvidenceDigests: provenance.verifiedDigests,
    issuedAt: input.issuedAt, expiresAt: input.expiresAt,
  });
  if (!issued.issued) return { issued: false, reason: "approval_rejected", detail: issued.reason };
  return { issued: true, approvalId: issued.approvalId, expiresAt: issued.expiresAt,
    verifiedEvidenceDigests: provenance.verifiedDigests };
}
