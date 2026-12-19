import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID, createHash } from "node:crypto";
import { Pool } from "pg";
import { PostgresOperatorAuditStore } from "./postgres-operator-audit.js";
import { PostgresEvidenceStore } from "./postgres-evidence-store.js";
import { PostgresResumeApprovalStore } from "./postgres-resume-approval.js";
import { issueApprovalFromVerifiedProvenance } from "./provenance-approval.js";
import type { OperatorDecisionInput } from "./operator-reconciliation.js";
import type { ExpectedProvenanceArtifact, ProvenanceContext } from "./evidence-provenance.js";

const databaseUrl = process.env.CARLYX_TEST_DATABASE_URL;
const sha = (value: string) => "sha256:" + createHash("sha256").update(value, "utf8").digest("hex");

test("provenance-gated approval composes real PostgreSQL audit, evidence and one-time approval stores", {
  skip: !databaseUrl,
}, async (t) => {
  const admin = new Pool({ connectionString: databaseUrl, max: 2 });
  const schema = "carlyx_provenance_approval_it_" + randomUUID().replace(/-/g, "");
  await admin.query(`CREATE SCHEMA ${schema}`);
  const pool = new Pool({ connectionString: databaseUrl, max: 8, options: `-c search_path=${schema}` });
  t.after(async () => {
    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  });

  await pool.query(readFileSync("db/schema/worker_command_ledger.sql", "utf8"));
  await pool.query(readFileSync("db/schema/operator_reconciliation_audit.sql", "utf8"));
  await pool.query(readFileSync("db/schema/evidence_artifact.sql", "utf8"));
  await pool.query(readFileSync("db/schema/resume_approval.sql", "utf8"));

  const workerId = randomUUID(), missionId = randomUUID(), actionId = randomUUID();
  const commandId = randomUUID(), actorId = randomUUID(), decisionId = randomUUID();
  const approvalId = randomUUID(), ledgerKey = "c".repeat(64);
  const actionDigest = sha("provenance-action"), payloadDigest = sha("provenance-payload");
  const evidenceContent = "Independent worker observation: command was not executed.";
  const evidenceDigest = sha(evidenceContent);
  const nowMs = Date.now();
  const issuedAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + 240_000).toISOString();
  const decidedAt = new Date(nowMs - 1_000).toISOString();

  await pool.query(`INSERT INTO carlyx_worker_command_ledger
    (ledger_key,worker_id,mission_id,action_id,idempotency_key,command_id,action_digest,payload_digest,command_payload,status,created_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,'reserved',$10)`,
    [ledgerKey, workerId, missionId, actionId, "provenance-approval-e2e", commandId,
      actionDigest, payloadDigest, JSON.stringify({ bounded: true }), new Date(nowMs - 180_000)]);

  const decision: OperatorDecisionInput = {
    decisionId, ledgerKey, commandId, workerId, missionId, actionDigest, actorId,
    resolution: "confirm_not_executed", evidenceDigests: [evidenceDigest],
    rationale: "Independent evidence supports the non-execution reconciliation.",
    decidedAt,
  };
  assert.deepEqual(await new PostgresOperatorAuditStore(pool).recordDecision(decision, nowMs), { recorded: true });

  const evidenceStore = new PostgresEvidenceStore(pool);
  const stored = await evidenceStore.put({
    decisionId, actorId, sourceKind: "worker_result", sourceRef: commandId, content: evidenceContent,
  });
  assert.equal(stored.stored, true);
  if (!stored.stored) return;

  const context: ProvenanceContext = {
    decisionId, actorId, resolution: "confirm_not_executed", decidedAt,
    ledger: { ledgerKey, commandId, workerId, missionId, actionDigest },
  };
  const expected: ExpectedProvenanceArtifact[] = [{
    digest: evidenceDigest, sourceKind: "worker_result", sourceRef: commandId,
  }];
  const approvalStore = new PostgresResumeApprovalStore(pool);

  const rejected = await issueApprovalFromVerifiedProvenance({
    context, expected: [{ ...expected[0]!, digest: sha("not-the-stored-evidence") }],
    artifactIds: [stored.artifactId], approvalId: randomUUID(), payloadDigest,
    issuedAt, expiresAt, nowMs,
  }, evidenceStore, approvalStore);
  assert.equal(rejected.issued, false);
  if (!rejected.issued) assert.equal(rejected.reason, "provenance_rejected");

  const issued = await issueApprovalFromVerifiedProvenance({
    context, expected, artifactIds: [stored.artifactId], approvalId, payloadDigest,
    issuedAt, expiresAt, nowMs,
  }, evidenceStore, approvalStore);
  assert.equal(issued.issued, true);
  if (!issued.issued) return;
  assert.deepEqual(issued.verifiedEvidenceDigests, [evidenceDigest]);

  const row = await pool.query(
    "SELECT approval_id,ledger_key,decision_id,actor_id,action_digest,payload_digest,consumed_at FROM carlyx_resume_approval WHERE approval_id=$1",
    [approvalId],
  );
  assert.equal(row.rowCount, 1);
  assert.equal(row.rows[0]?.ledger_key, ledgerKey);
  assert.equal(row.rows[0]?.decision_id, decisionId);
  assert.equal(row.rows[0]?.actor_id, actorId);
  assert.equal(row.rows[0]?.action_digest, actionDigest);
  assert.equal(row.rows[0]?.payload_digest, payloadDigest);
  assert.equal(row.rows[0]?.consumed_at, null);
  // Issuance creates authorization only; no worker command or dispatch is created here.
});
