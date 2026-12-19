import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {randomUUID,createHash} from "node:crypto";
import {Pool} from "pg";
import {PostgresOperatorAuditStore} from "./postgres-operator-audit.js";
import {PostgresEvidenceStore} from "./postgres-evidence-store.js";
import type {OperatorDecisionInput} from "./operator-reconciliation.js";
const databaseUrl=process.env.CARLYX_TEST_DATABASE_URL,sha=(s:string)=>"sha256:"+createHash("sha256").update(s).digest("hex");
test("PostgreSQL evidence storage binds bytes to audited decisions and prevents mutation",{skip:!databaseUrl},async(t)=>{
 const admin=new Pool({connectionString:databaseUrl,max:2}),schema="carlyx_evidence_it_"+randomUUID().replace(/-/g,"");
 await admin.query(`CREATE SCHEMA ${schema}`);
 const pool=new Pool({connectionString:databaseUrl,max:6,options:`-c search_path=${schema}`});
 t.after(async()=>{await pool.end();await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);await admin.end();});
 await pool.query(readFileSync("db/schema/worker_command_ledger.sql","utf8"));
 await pool.query(readFileSync("db/schema/operator_reconciliation_audit.sql","utf8"));
 await pool.query(readFileSync("db/schema/evidence_artifact.sql","utf8"));
 const workerId=randomUUID(),missionId=randomUUID(),actionId=randomUUID(),commandId=randomUUID(),actorId=randomUUID(),decisionId=randomUUID(),ledgerKey="b".repeat(64);
 const actionDigest=sha("action"),payloadDigest=sha("payload"),content="worker result: read-only page title verified",evidenceDigest=sha(content),now=Date.now();
 await pool.query(`INSERT INTO carlyx_worker_command_ledger(ledger_key,worker_id,mission_id,action_id,idempotency_key,command_id,action_digest,payload_digest,command_payload,status,created_at)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,'reserved',$10)`,
 [ledgerKey,workerId,missionId,actionId,"evidence-test",commandId,actionDigest,payloadDigest,"{}",new Date(now-180000)]);
 const decision:OperatorDecisionInput={decisionId,ledgerKey,commandId,workerId,missionId,actionDigest,actorId,resolution:"confirm_not_executed",evidenceDigests:[evidenceDigest],rationale:"Independent observation confirms the command was not executed.",decidedAt:new Date(now).toISOString()};
 assert.deepEqual(await new PostgresOperatorAuditStore(pool).recordDecision(decision,now),{recorded:true});
 const store=new PostgresEvidenceStore(pool),put=await store.put({decisionId,actorId,sourceKind:"worker_result",sourceRef:commandId,content});
 assert.equal(put.stored,true);if(!put.stored)return;
 const read=await store.read({artifactId:put.artifactId,decisionId,actorId});assert.equal(read.found,true);
 if(read.found){assert.equal(read.content,content);assert.equal(read.digest,evidenceDigest);}
 assert.deepEqual(await store.read({artifactId:put.artifactId,decisionId,actorId:workerId}),{found:false,reason:"not_found"});
 assert.deepEqual(await store.put({decisionId,actorId,sourceKind:"worker_result",sourceRef:commandId,content:"not audited"}),{stored:false,reason:"evidence_not_audited"});
 await assert.rejects(()=>pool.query("DELETE FROM carlyx_evidence_artifact WHERE artifact_id=$1",[put.artifactId]),/evidence_artifact_is_append_only/);
 await assert.rejects(()=>pool.query("UPDATE carlyx_evidence_artifact SET content_bytes=$2 WHERE artifact_id=$1",[put.artifactId,Buffer.from("tampered")]),/evidence_artifact_is_append_only/);
});
