import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { verifyEvidenceProvenance, type ProvenanceArtifact, type ProvenanceContext } from "./evidence-provenance.js";
const hash=(s:string)=>"sha256:"+createHash("sha256").update(s).digest("hex");
const decisionId=randomUUID(),actorId=randomUUID(),commandId=randomUUID(),workerId=randomUUID(),missionId=randomUUID();
const decidedAt="2026-12-19T12:00:00.000Z",createdAt="2026-12-19T12:00:10.000Z",content="worker reported a bounded result";
const digest=hash(content);
const context:ProvenanceContext={decisionId,actorId,resolution:"confirm_not_executed",decidedAt,ledger:{ledgerKey:"a".repeat(64),commandId,workerId,missionId,actionDigest:hash("action")}};
const artifact:ProvenanceArtifact={artifactId:randomUUID(),decisionId,actorId,sourceKind:"worker_result",sourceRef:commandId,digest,content,createdAt};
const expected=[{digest,sourceKind:"worker_result" as const,sourceRef:commandId}];
test("accepts matching decision, command, source, timestamp and bytes",()=>assert.equal(verifyEvidenceProvenance(context,expected,[artifact],Date.parse(createdAt)).valid,true));
test("rejects another decision or actor",()=>{
 assert.equal(verifyEvidenceProvenance(context,expected,[{...artifact,decisionId:randomUUID()}],Date.parse(createdAt)).valid,false);
 assert.equal(verifyEvidenceProvenance(context,expected,[{...artifact,actorId:randomUUID()}],Date.parse(createdAt)).valid,false);
});
test("rejects source substitution and worker source not bound to command",()=>{
 assert.equal(verifyEvidenceProvenance(context,[{digest,sourceKind:"worker_result" as const,sourceRef:randomUUID()}],[artifact],Date.parse(createdAt)).valid,false);
 assert.equal(verifyEvidenceProvenance(context,expected,[{...artifact,sourceRef:randomUUID()}],Date.parse(createdAt)).valid,false);
});
test("rejects artifacts recorded before decision or in future",()=>{
 assert.equal(verifyEvidenceProvenance(context,expected,[{...artifact,createdAt:"2026-12-19T11:00:00.000Z"}],Date.parse(createdAt)).valid,false);
 assert.equal(verifyEvidenceProvenance(context,expected,[{...artifact,createdAt:"2026-12-19T13:00:00.000Z"}],Date.parse(createdAt)).valid,false);
});
test("rejects tampering, missing and duplicate artifacts",()=>{
 assert.equal(verifyEvidenceProvenance(context,expected,[{...artifact,content:"tampered"}],Date.parse(createdAt)).valid,false);
 assert.equal(verifyEvidenceProvenance(context,expected,[],Date.parse(createdAt)).valid,false);
 assert.equal(verifyEvidenceProvenance(context,expected,[artifact,artifact],Date.parse(createdAt)).valid,false);
});
test("accepts operator observation only when expected source metadata matches",()=>{
 const obs={...artifact,sourceKind:"operator_observation" as const,sourceRef:"observation:42"};
 const exp=[{digest,sourceKind:"operator_observation" as const,sourceRef:"observation:42"}];
 assert.equal(verifyEvidenceProvenance(context,exp,[obs],Date.parse(createdAt)).valid,true);
});
test("rejects malformed context and oversize content",()=>{
 assert.equal(verifyEvidenceProvenance({...context,actorId:"bad"},expected,[artifact],Date.parse(createdAt)).valid,false);
 assert.equal(verifyEvidenceProvenance(context,expected,[{...artifact,content:"x".repeat(65*1024)}],Date.parse(createdAt)).valid,false);
});
