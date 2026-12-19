import { createHash } from "node:crypto";

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256=/^sha256:[a-f0-9]{64}$/;
const MAX_ARTIFACTS=12, MAX_ARTIFACT_BYTES=64*1024, MAX_TOTAL_BYTES=256*1024;
const CLOCK_SKEW_MS=30_000;

export type ProvenanceSourceKind="worker_result"|"operator_observation";
export interface ProvenanceArtifact {
 artifactId:string; decisionId:string; actorId:string; sourceKind:ProvenanceSourceKind;
 sourceRef:string; digest:string; content:string; createdAt:string;
}
export interface ProvenanceContext {
 decisionId:string; actorId:string; resolution:"confirm_not_executed"|"confirm_completed"|"confirm_failed"|"escalate";
 decidedAt:string;
 ledger:{ledgerKey:string;commandId:string;workerId:string;missionId:string;actionDigest:string;};
}
export interface ExpectedProvenanceArtifact {digest:string;sourceKind:ProvenanceSourceKind;sourceRef:string;}
export type ProvenanceResult=
 |{valid:true;verifiedDigests:string[];sourceKinds:ProvenanceSourceKind[]}
 |{valid:false;reason:"invalid_context"|"invalid_expected_set"|"missing_artifact"|"duplicate_artifact"|"unexpected_artifact"|"identity_mismatch"|"source_mismatch"|"invalid_timestamp"|"artifact_predates_decision"|"invalid_content"|"digest_mismatch"|"evidence_too_large"};

/** Verifies artifact bytes and their recorded chain to one immutable operator decision and ledger command.
 * This proves integrity and consistency of recorded provenance, not that a worker's claim is truthful.
 */
export function verifyEvidenceProvenance(context:ProvenanceContext, expected:readonly ExpectedProvenanceArtifact[], artifacts:readonly ProvenanceArtifact[], nowMs=Date.now()):ProvenanceResult{
 const fail=(reason:Exclude<ProvenanceResult,{valid:true}>["reason"]):ProvenanceResult=>({valid:false,reason});
 if(!context||!UUID.test(context.decisionId)||!UUID.test(context.actorId)||!context.ledger||
   !/^[a-f0-9]{64}$/i.test(context.ledger.ledgerKey)||!UUID.test(context.ledger.commandId)||
   !UUID.test(context.ledger.workerId)||!UUID.test(context.ledger.missionId)||!SHA256.test(context.ledger.actionDigest)||
   !["confirm_not_executed","confirm_completed","confirm_failed","escalate"].includes(context.resolution)||
   !Number.isSafeInteger(nowMs)||!Number.isFinite(Date.parse(context.decidedAt)))return fail("invalid_context");
 if(!Array.isArray(expected)||!Array.isArray(artifacts)||expected.length<1||expected.length>MAX_ARTIFACTS||
   artifacts.length>MAX_ARTIFACTS||expected.some(x=>!x||!SHA256.test(x.digest)||
   !["worker_result","operator_observation"].includes(x.sourceKind)||typeof x.sourceRef!=="string"||
   !/^[A-Za-z0-9._:-]{1,128}$/.test(x.sourceRef))||new Set(expected.map(x=>x.digest)).size!==expected.length)
   return fail("invalid_expected_set");
 if(artifacts.length!==expected.length)return fail(artifacts.length<expected.length?"missing_artifact":"unexpected_artifact");
 const byDigest=new Map(expected.map(x=>[x.digest,x])); const seen=new Set<string>();
 let total=0; const sourceKinds=new Set<ProvenanceSourceKind>();
 const decisionTime=Date.parse(context.decidedAt);
 for(const a of artifacts){
  if(!a||!UUID.test(a.artifactId)||!UUID.test(a.decisionId)||!UUID.test(a.actorId)||
    !["worker_result","operator_observation"].includes(a.sourceKind)||typeof a.sourceRef!=="string"||
    !SHA256.test(a.digest)||typeof a.content!=="string")return fail("invalid_content");
  if(seen.has(a.digest))return fail("duplicate_artifact"); seen.add(a.digest);
  const e=byDigest.get(a.digest); if(!e)return fail("unexpected_artifact");
  if(a.decisionId!==context.decisionId||a.actorId!==context.actorId)return fail("identity_mismatch");
  if(a.sourceKind!==e.sourceKind||a.sourceRef!==e.sourceRef)return fail("source_mismatch");
  if(a.sourceKind==="worker_result"&&a.sourceRef!==context.ledger.commandId)return fail("source_mismatch");
  const created=Date.parse(a.createdAt);
  if(!Number.isFinite(created)||created>nowMs+CLOCK_SKEW_MS)return fail("invalid_timestamp");
  if(created<decisionTime-CLOCK_SKEW_MS)return fail("artifact_predates_decision");
  const bytes=Buffer.byteLength(a.content,"utf8"); total+=bytes;
  if(bytes<1||bytes>MAX_ARTIFACT_BYTES||total>MAX_TOTAL_BYTES||a.content.includes("\0")||a.content.includes("\uFFFD"))return fail("evidence_too_large");
  const actual="sha256:"+createHash("sha256").update(a.content,"utf8").digest("hex");
  if(actual!==a.digest)return fail("digest_mismatch");
  sourceKinds.add(a.sourceKind);
 }
 return{valid:true,verifiedDigests:[...seen].sort(),sourceKinds:[...sourceKinds].sort()};
}
