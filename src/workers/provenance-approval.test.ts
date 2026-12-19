import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { issueApprovalFromVerifiedProvenance } from "./provenance-approval.js";
import type { ReadEvidenceResult } from "./postgres-evidence-store.js";
const hash=(s:string)=>"sha256:"+createHash("sha256").update(s).digest("hex");
const decisionId=randomUUID(),actorId=randomUUID(),commandId=randomUUID(),workerId=randomUUID(),missionId=randomUUID();
const content="worker result captured and stored";
const digest=hash(content);
const now=Date.parse("2026-12-19T18:00:00.000Z");
const artifact:ReadEvidenceResult={found:true,artifactId:randomUUID(),decisionId,actorId,sourceKind:"worker_result",sourceRef:commandId,digest,content,byteLength:Buffer.byteLength(content),createdAt:"2026-12-19T17:59:40.000Z"};
const input={
 context:{decisionId,actorId,resolution:"confirm_not_executed" as const,decidedAt:"2026-12-19T17:59:30.000Z",
  ledger:{ledgerKey:"a".repeat(64),commandId,workerId,missionId,actionDigest:hash("action")}},
 expected:[{digest,sourceKind:"worker_result" as const,sourceRef:commandId}],
 artifactIds:[artifact.artifactId],approvalId:randomUUID(),payloadDigest:hash("payload"),
 issuedAt:new Date(now).toISOString(),expiresAt:new Date(now+120_000).toISOString(),nowMs:now,
};
function dependencies(read:ReadEvidenceResult=artifact,issueResult:{issued:true;approvalId:string;expiresAt:string}|{issued:false;reason:"invalid_input"|"ledger_not_resumable"|"decision_not_authorized"|"evidence_set_mismatch"|"approval_already_exists"|"ledger_missing"}={issued:true,approvalId:input.approvalId,expiresAt:input.expiresAt}){
 const issued:unknown[]=[];
 return {issued,evidence:{async read(){return read;}},approvals:{async issue(v:unknown){issued.push(v);return issueResult;}}};
}
test("verifies stored bytes and metadata before issuing durable approval",async()=>{
 const d=dependencies();
 const result=await issueApprovalFromVerifiedProvenance(input,d.evidence,d.approvals);
 assert.equal(result.issued,true);
 assert.deepEqual(d.issued[0] && (d.issued[0] as {verifiedEvidenceDigests:string[]}).verifiedEvidenceDigests,[digest]);
});
test("does not issue when stored evidence is missing or corrupted",async()=>{
 const missing:ReadEvidenceResult={found:false,reason:"not_found"};
 const d=dependencies(missing);
 const result=await issueApprovalFromVerifiedProvenance(input,d.evidence,d.approvals);
 assert.deepEqual(result,{issued:false,reason:"evidence_unavailable",detail:"not_found"});
 assert.equal(d.issued.length,0);
 const corrupt=dependencies({...artifact,content:"altered"});
 const rejected=await issueApprovalFromVerifiedProvenance(input,corrupt.evidence,corrupt.approvals);
 assert.equal(rejected.issued,false);
 assert.equal(corrupt.issued.length,0);
});
test("rejects wrong resolution, expired window and duplicate artifact IDs",async()=>{
 const d=dependencies();
 assert.equal((await issueApprovalFromVerifiedProvenance({...input,context:{...input.context,resolution:"confirm_completed"}},d.evidence,d.approvals)).issued,false);
 assert.equal((await issueApprovalFromVerifiedProvenance({...input,expiresAt:new Date(now-1).toISOString()},d.evidence,d.approvals)).issued,false);
 assert.equal((await issueApprovalFromVerifiedProvenance({...input,artifactIds:[artifact.artifactId,artifact.artifactId]},d.evidence,d.approvals)).issued,false);
 assert.equal(d.issued.length,0);
});
test("propagates durable store rejection without dispatching",async()=>{
 const d=dependencies(artifact,{issued:false,reason:"ledger_not_resumable"});
 const result=await issueApprovalFromVerifiedProvenance(input,d.evidence,d.approvals);
 assert.deepEqual(result,{issued:false,reason:"approval_rejected",detail:"ledger_not_resumable"});
});
