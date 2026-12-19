import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID, createHash } from "node:crypto";
import { Pool } from "pg";
import { PostgresOperatorAuditStore } from "./postgres-operator-audit.js";
import { PostgresEvidenceVault } from "./evidence-vault.js";
import { PostgresResumeApprovalStore } from "./postgres-resume-approval.js";
import type { OperatorDecisionInput } from "./operator-reconciliation.js";

const databaseUrl = process.env.CARLYX_TEST_DATABASE_URL;
const sha = (s: string) => "sha256:" + createHash("sha256").update(s).digest("hex");

test("PostgreSQL resume approvals are actor-bound, digest-bound, expiring and single-use under concurrency", {
  skip: !databaseUrl,
}, async (t) => {
  const admin = new Pool({ connectionString: databaseUrl, max: 2 });
  const schema = "carlyx_resume_it_" + randomUUID().replace(/-/g, "");
  await admin.query(`CREATE SCHEMA ${schema}`);
  const pool = new Pool({ connectionString: databaseUrl, max: 8, options: `-c search_path=${schema}` });
  t.after(async () => { await pool.end(); await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await admin.end(); });
  await pool.query(readFileSync("db/schema/worker_command_ledger.sql", "utf8"));
  await pool.query(readFileSync("db/schema/operator_reconciliation_audit.sql", "utf8"));
  await pool.query(readFileSync("db/schema/evidence_vault.sql", "utf8"));
  await pool.query(readFileSync("db/schema/resume_approval.sql", "utf8"));

  const workerId=randomUUID(), missionId=randomUUID(), actionId=randomUUID(), commandId=randomUUID();
  const actorId=randomUUID(), ledgerKey="f".repeat(64), actionDigest=sha("action"), payloadDigest=sha("payload");
  const now=Date.now(), issuedAt=new Date(now).toISOString(), expiresAt=new Date(now+240_000).toISOString();
  await pool.query(`INSERT INTO carlyx_worker_command_ledger
    (ledger_key,worker_id,mission_id,action_id,idempotency_key,command_id,action_digest,payload_digest,command_payload,status,created_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,'reserved',$10)`,
    [ledgerKey,workerId,missionId,actionId,"resume-test",commandId,actionDigest,payloadDigest,JSON.stringify({safe:true}),new Date(now-180_000)]);
  const vault=new PostgresEvidenceVault(pool);
  const storedEvidence=await vault.save({ledgerKey,actorId,artifacts:[{content:"evidence",capturedAt:issuedAt}]});
  assert.equal(storedEvidence.saved,true);
  if (!storedEvidence.saved) return;
  const evidenceDigest=storedEvidence.digests[0]!;
  const decisionId=randomUUID();
  const decision:OperatorDecisionInput={decisionId,ledgerKey,commandId,workerId,missionId,actionDigest,actorId,
    resolution:"confirm_not_executed",evidenceDigests:[evidenceDigest],
    rationale:"Independent evidence review confirms no worker execution occurred.",decidedAt:issuedAt};
  assert.deepEqual(await new PostgresOperatorAuditStore(pool).recordDecision(decision,now),{recorded:true});
  const store=new PostgresResumeApprovalStore(pool), approvalId=randomUUID();
  const issue={approvalId,ledgerKey,decisionId,actorId,actionDigest,payloadDigest,issuedAt,expiresAt};
  const wrongEvidence = await store.issue({...issue,ledgerKey:"e".repeat(64)});
  assert.equal(wrongEvidence.issued ? "issued" : wrongEvidence.reason,"evidence_not_verified");
  const wrongActor = await store.issue({...issue,actorId:workerId});
  assert.equal(wrongActor.issued ? "issued" : wrongActor.reason,"evidence_not_verified");
  assert.equal((await store.issue(issue)).issued,true);
  const duplicateApproval = await store.issue({...issue,approvalId:randomUUID()});
  assert.equal(duplicateApproval.issued ? "issued" : duplicateApproval.reason,"approval_already_exists");

  const actorMismatch = await store.consume({approvalId,actorId:workerId,now:issuedAt});
  assert.equal(actorMismatch.consumed ? "consumed" : actorMismatch.reason,"actor_mismatch");
  const concurrent=await Promise.all([
    store.consume({approvalId,actorId,now:issuedAt}),
    store.consume({approvalId,actorId,now:issuedAt}),
  ]);
  assert.equal(concurrent.filter(x=>x.consumed).length,1);
  assert.equal(concurrent.filter(x=>!x.consumed && x.reason==="approval_already_consumed").length,1);
  const row=await pool.query("SELECT consumed_at FROM carlyx_resume_approval WHERE approval_id=$1",[approvalId]);
  assert.ok(row.rows[0]?.consumed_at);

  const expiredId=randomUUID(), expiredDecisionId=randomUUID();
  const secondKey="a".repeat(64), secondCommand=randomUUID();
  await pool.query(`INSERT INTO carlyx_worker_command_ledger
    (ledger_key,worker_id,mission_id,action_id,idempotency_key,command_id,action_digest,payload_digest,command_payload,status,created_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,'reserved',$10)`,
    [secondKey,workerId,missionId,actionId,"resume-expired",secondCommand,actionDigest,payloadDigest,"{}",new Date(now-180_000)]);
  const secondEvidence=await vault.save({ledgerKey:secondKey,actorId,artifacts:[{content:"expired evidence",capturedAt:issuedAt}]});
  assert.equal(secondEvidence.saved,true);
  if (!secondEvidence.saved) return;
  const secondDecision={...decision,decisionId:expiredDecisionId,ledgerKey:secondKey,commandId:secondCommand,evidenceDigests:secondEvidence.digests};
  assert.equal((await new PostgresOperatorAuditStore(pool).recordDecision(secondDecision,now)).recorded,true);
  await pool.query("INSERT INTO carlyx_resume_approval (approval_id,ledger_key,decision_id,actor_id,action_digest,payload_digest,issued_at,expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
    [expiredId,secondKey,expiredDecisionId,actorId,actionDigest,payloadDigest,new Date(now-600_000),new Date(now-300_000)]);
  const expired = await store.consume({approvalId:expiredId,actorId,now:issuedAt});
  assert.equal(expired.consumed ? "consumed" : expired.reason,"approval_expired");
  await assert.rejects(()=>pool.query("DELETE FROM carlyx_resume_approval WHERE approval_id=$1",[approvalId]),/resume_approval_is_append_only_except_consumption/);
});
