import { createHash, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BYTES=64*1024, MAX_TOTAL_BYTES=256*1024, MAX_ARTIFACTS=12;
const MEDIA_TYPE="text/plain; charset=utf-8";
export type EvidenceSourceKind="worker_result"|"operator_observation";
export interface StoreEvidenceInput {artifactId?:string;decisionId:string;actorId:string;sourceKind:EvidenceSourceKind;sourceRef:string;content:string;}
export type StoreEvidenceResult=
 |{stored:true;artifactId:string;digest:string;byteLength:number}
 |{stored:false;reason:"invalid_input"|"decision_not_authorized"|"evidence_not_audited"|"evidence_limit_exceeded"|"artifact_already_exists"};
export type ReadEvidenceResult=
 |{found:true;artifactId:string;decisionId:string;actorId:string;sourceKind:EvidenceSourceKind;sourceRef:string;digest:string;content:string;byteLength:number;createdAt:string}
 |{found:false;reason:"invalid_input"|"not_found"|"integrity_failure"};
function hash(content:string){return "sha256:"+createHash("sha256").update(content,"utf8").digest("hex");}
function validText(content:unknown):content is string{return typeof content==="string"&&content.length>0&&!content.includes("\0")&&!content.includes("\uFFFD")&&Buffer.byteLength(content,"utf8")<=MAX_BYTES;}
/** Stores bounded UTF-8 evidence already referenced by an immutable operator decision. */
export class PostgresEvidenceStore{
 constructor(private readonly pool:Pool){}
 async put(input:StoreEvidenceInput):Promise<StoreEvidenceResult>{
  const artifactId=input.artifactId??randomUUID();
  if(!UUID.test(artifactId)||!UUID.test(input.decisionId)||!UUID.test(input.actorId)||
   (input.sourceKind!=="worker_result"&&input.sourceKind!=="operator_observation")||
   typeof input.sourceRef!=="string"||input.sourceRef.trim().length<1||input.sourceRef.length>128||
   !/^[A-Za-z0-9._:-]+$/.test(input.sourceRef)||!validText(input.content))return{stored:false,reason:"invalid_input"};
  const bytes=Buffer.from(input.content,"utf8"),digest=hash(input.content);
  const client:PoolClient=await this.pool.connect();
  try{
   await client.query("BEGIN");
   // Serialize per-decision quota checks so concurrent inserts cannot exceed the aggregate cap.
   await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[input.decisionId]);
   const decision=await client.query<{actor_id:string}>("SELECT actor_id FROM carlyx_operator_reconciliation_audit WHERE decision_id=$1 FOR SHARE",[input.decisionId]);
   if(decision.rowCount!==1||decision.rows[0]?.actor_id!==input.actorId){await client.query("ROLLBACK");return{stored:false,reason:"decision_not_authorized"};}
   const audited=await client.query("SELECT 1 FROM carlyx_operator_reconciliation_evidence WHERE decision_id=$1 AND evidence_digest=$2",[input.decisionId,digest]);
   if(audited.rowCount!==1){await client.query("ROLLBACK");return{stored:false,reason:"evidence_not_audited"};}
   const totals=await client.query<{artifact_count:number;total_bytes:number}>(
    "SELECT count(*)::int AS artifact_count,COALESCE(sum(octet_length(content_bytes)),0)::int AS total_bytes FROM carlyx_evidence_artifact WHERE decision_id=$1",[input.decisionId]);
   const count=Number(totals.rows[0]?.artifact_count??0),total=Number(totals.rows[0]?.total_bytes??0);
   if(count>=MAX_ARTIFACTS||total+bytes.byteLength>MAX_TOTAL_BYTES){await client.query("ROLLBACK");return{stored:false,reason:"evidence_limit_exceeded"};}
   await client.query(`INSERT INTO carlyx_evidence_artifact
    (artifact_id,decision_id,actor_id,evidence_digest,media_type,source_kind,source_ref,content_bytes)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [artifactId,input.decisionId,input.actorId,digest,MEDIA_TYPE,input.sourceKind,input.sourceRef,bytes]);
   await client.query("COMMIT");
   return{stored:true,artifactId,digest,byteLength:bytes.byteLength};
  }catch(error){
   await client.query("ROLLBACK").catch(()=>undefined);
   const dbError=error as{code?:string};
   if(dbError.code==="23505")return{stored:false,reason:"artifact_already_exists"};
   throw error;
  }finally{client.release();}
 }
 /** Internal Core read path; bytes are re-hashed before exposure. */
 async read(input:{artifactId:string;decisionId:string;actorId:string}):Promise<ReadEvidenceResult>{
  if(!UUID.test(input.artifactId)||!UUID.test(input.decisionId)||!UUID.test(input.actorId))return{found:false,reason:"invalid_input"};
  const result=await this.pool.query<{
   artifact_id:string;decision_id:string;actor_id:string;evidence_digest:string;media_type:string;
   source_kind:EvidenceSourceKind;source_ref:string;content_bytes:Buffer;created_at:Date|string;
  }>(`SELECT artifact_id,decision_id,actor_id,evidence_digest,media_type,source_kind,source_ref,content_bytes,created_at
      FROM carlyx_evidence_artifact WHERE artifact_id=$1 AND decision_id=$2 AND actor_id=$3`,
      [input.artifactId,input.decisionId,input.actorId]);
  const row=result.rows[0];
  if(result.rowCount!==1||!row)return{found:false,reason:"not_found"};
  if(row.media_type!==MEDIA_TYPE||!Buffer.isBuffer(row.content_bytes)||row.content_bytes.length<1||row.content_bytes.length>MAX_BYTES)return{found:false,reason:"integrity_failure"};
  const content=row.content_bytes.toString("utf8");
  if(!validText(content)||!Buffer.from(content,"utf8").equals(row.content_bytes)||hash(content)!==row.evidence_digest)return{found:false,reason:"integrity_failure"};
  return{found:true,artifactId:row.artifact_id,decisionId:row.decision_id,actorId:row.actor_id,sourceKind:row.source_kind,sourceRef:row.source_ref,digest:row.evidence_digest,content,byteLength:row.content_bytes.length,createdAt:row.created_at instanceof Date?row.created_at.toISOString():new Date(row.created_at).toISOString()};
 }
}
