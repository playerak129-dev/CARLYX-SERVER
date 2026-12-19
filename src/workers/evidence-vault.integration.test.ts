import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { PostgresEvidenceVault } from "./evidence-vault.js";
import { PostgresOperatorAuditStore } from "./postgres-operator-audit.js";
import type { OperatorDecisionInput } from "./operator-reconciliation.js";
const databaseUrl = process.env.CARLYX_TEST_DATABASE_URL;
test("PostgreSQL evidence vault binds content to ledger and actor and keeps it immutable", { skip: !databaseUrl }, async (t) => {
  const admin = new Pool({ connectionString: databaseUrl, max: 2 });
  const schema = "carlyx_vault_it_" + randomUUID().replace(/-/g, "");
  await admin.query("CREATE SCHEMA " + schema);
  const pool = new Pool({ connectionString: databaseUrl, max: 8, options: "-c search_path=" + schema });
  t.after(async () => { await pool.end(); await admin.query("DROP SCHEMA IF EXISTS " + schema + " CASCADE"); await admin.end(); });
  await pool.query(readFileSync("db/schema/worker_command_ledger.sql", "utf8"));
  await pool.query(readFileSync("db/schema/operator_reconciliation_audit.sql", "utf8"));
  await pool.query(readFileSync("db/schema/evidence_vault.sql", "utf8"));
  const workerId=randomUUID(), missionId=randomUUID(), actionId=randomUUID(), commandId=randomUUID();
  const actorId=randomUUID(), ledgerKey="c".repeat(64), actionDigest="sha256:"+"d".repeat(64);
  const payloadDigest="sha256:"+"e".repeat(64), now=Date.now(), capturedAt=new Date(now).toISOString();
  await pool.query("INSERT INTO carlyx_worker_command_ledger (ledger_key,worker_id,mission_id,action_id,idempotency_key,command_id,action_digest,payload_digest,command_payload,status,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,'reserved',$10)",
    [ledgerKey,workerId,missionId,actionId,"vault-test",commandId,actionDigest,payloadDigest,"{}",new Date(now-180_000)]);
  const vault=new PostgresEvidenceVault(pool);
  const saved=await vault.save({ledgerKey,actorId,artifacts:[{content:"Worker execution was not observed.",capturedAt,sourceUrl:"https://example.com/audit"}]});
  assert.equal(saved.saved,true);
  if (!saved.saved) return;
  const evidenceDigest=saved.digests[0]!;
  const decisionId=randomUUID();
  const decision:OperatorDecisionInput={decisionId,ledgerKey,commandId,workerId,missionId,actionDigest,actorId,
    resolution:"confirm_not_executed",evidenceDigests:[evidenceDigest],
    rationale:"Independent review confirms no execution occurred.",decidedAt:capturedAt};
  assert.deepEqual(await new PostgresOperatorAuditStore(pool).recordDecision(decision,now),{recorded:true});
  const loaded=await vault.loadForDecision({decisionId,actorId});
  assert.equal(loaded.loaded,true);
  if (loaded.loaded) { assert.equal(loaded.artifacts[0]?.content,"Worker execution was not observed."); assert.equal(loaded.artifacts[0]?.digest,evidenceDigest); }
  assert.deepEqual(await vault.loadForDecision({decisionId,actorId:workerId}),{loaded:false,reason:"actor_mismatch"});
  const secondLedgerKey="f".repeat(64), secondCommandId=randomUUID(), secondDecisionId=randomUUID();
  await pool.query("INSERT INTO carlyx_worker_command_ledger (ledger_key,worker_id,mission_id,action_id,idempotency_key,command_id,action_digest,payload_digest,command_payload,status,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,'reserved',$10)",
    [secondLedgerKey,workerId,missionId,actionId,"vault-actor-mismatch",secondCommandId,actionDigest,payloadDigest,"{}",new Date(now-180_000)]);
  const secondSaved=await vault.save({ledgerKey:secondLedgerKey,actorId,artifacts:[{content:"evidence captured by a different actor",capturedAt}]});
  assert.equal(secondSaved.saved,true);
  if (secondSaved.saved) {
    const mismatchedDecision:OperatorDecisionInput={decisionId:secondDecisionId,ledgerKey:secondLedgerKey,commandId:secondCommandId,workerId,missionId,actionDigest,actorId:workerId,
      resolution:"confirm_not_executed",evidenceDigests:secondSaved.digests,rationale:"Testing evidence actor mismatch.",decidedAt:capturedAt};
    assert.deepEqual(await new PostgresOperatorAuditStore(pool).recordDecision(mismatchedDecision,now),{recorded:true});
    assert.deepEqual(await vault.loadForDecision({decisionId:secondDecisionId,actorId:workerId}),{loaded:false,reason:"evidence_missing"});
  }
  await assert.rejects(() => pool.query("UPDATE carlyx_evidence_artifact SET content='tampered' WHERE ledger_key=$1",[ledgerKey]), /evidence_vault_is_append_only/);
  await assert.rejects(() => pool.query("DELETE FROM carlyx_evidence_artifact WHERE ledger_key=$1",[ledgerKey]), /evidence_vault_is_append_only/);
  await assert.rejects(() => pool.query("TRUNCATE carlyx_evidence_artifact"), /evidence_vault_is_append_only/);
  const rejected=await vault.save({ledgerKey,actorId,artifacts:[{content:"different",capturedAt}]});
  assert.equal(rejected.saved,false);
  if (!rejected.saved) assert.equal(rejected.reason,"ledger_not_pending");
});
