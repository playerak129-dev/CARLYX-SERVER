import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {PostgresEvidenceStore} from "./postgres-evidence-store.js";
const uuid="11111111-1111-4111-8111-111111111111",decisionId="22222222-2222-4222-8222-222222222222",actorId="33333333-3333-4333-8333-333333333333";
const digest=(s:string)=>"sha256:"+createHash("sha256").update(s).digest("hex");
function fakePool(o:{actor?:string;audited?:boolean;count?:number;total?:number}={}){
 const calls:Array<{sql:string;params?:unknown[]}>=[];
 const client={async query(sql:string,params?:unknown[]){
  calls.push({sql,params});
  if(sql.includes("SELECT actor_id FROM carlyx_operator"))return{rowCount:1,rows:[{actor_id:o.actor??actorId}]};
  if(sql.includes("SELECT 1 FROM carlyx_operator"))return{rowCount:o.audited===false?0:1,rows:o.audited===false?[]:[{}]};
  if(sql.includes("SELECT count(*)::int"))return{rowCount:1,rows:[{artifact_count:o.count??0,total_bytes:o.total??0}]};
  return{rowCount:1,rows:[]};
 },release(){}};
 return{calls,async connect(){return client;},async query(){return{rowCount:0,rows:[]};}} as never as import("pg").Pool&{calls:typeof calls};
}
test("stores bytes only when computed digest is already audited",async()=>{
 const pool=fakePool(),store=new PostgresEvidenceStore(pool);
 const result=await store.put({artifactId:uuid,decisionId,actorId,sourceKind:"worker_result",sourceRef:"cmd:123",content:"verified observation"});
 assert.deepEqual(result,{stored:true,artifactId:uuid,digest:digest("verified observation"),byteLength:Buffer.byteLength("verified observation")});
 const insert=(pool as unknown as{calls:Array<{sql:string;params?:unknown[]}>}).calls.find(x=>x.sql.includes("INSERT INTO carlyx_evidence_artifact"));
 assert.equal(insert?.params?.[3],digest("verified observation"));assert.ok(Buffer.isBuffer(insert?.params?.[7]));
});
test("rejects wrong actor, unaudited digest and aggregate quota overflow",async()=>{
 const actorPool=fakePool({actor:"44444444-4444-4444-8444-444444444444"});
 assert.deepEqual(await new PostgresEvidenceStore(actorPool).put({decisionId,actorId,sourceKind:"operator_observation",sourceRef:"note:1",content:"observation"}),{stored:false,reason:"decision_not_authorized"});
 const auditPool=fakePool({audited:false});
 assert.deepEqual(await new PostgresEvidenceStore(auditPool).put({decisionId,actorId,sourceKind:"operator_observation",sourceRef:"note:1",content:"observation"}),{stored:false,reason:"evidence_not_audited"});
 const quotaPool=fakePool({count:12});
 assert.deepEqual(await new PostgresEvidenceStore(quotaPool).put({decisionId,actorId,sourceKind:"operator_observation",sourceRef:"note:1",content:"observation"}),{stored:false,reason:"evidence_limit_exceeded"});
});
test("rejects malformed, empty, oversized and NUL input before database access",async()=>{
 const pool=fakePool(),store=new PostgresEvidenceStore(pool),base={decisionId,actorId,sourceKind:"worker_result" as const,sourceRef:"cmd:1",content:"valid"};
 for(const input of [{...base,content:""},{...base,content:"x".repeat(65537)},{...base,content:"a\0b"},{...base,sourceRef:"https://example.com"},{...base,decisionId:"bad"}])
  assert.deepEqual(await store.put(input),{stored:false,reason:"invalid_input"});
 assert.equal((pool as unknown as{calls:unknown[]}).calls.length,0);
});
