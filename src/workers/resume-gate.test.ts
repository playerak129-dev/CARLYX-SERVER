import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { evaluateResumeGate, type ResumeGateInput } from "./resume-gate.js";
const operator="123e4567-e89b-42d3-a456-426614174000", command="123e4567-e89b-42d3-a456-426614174001", worker="123e4567-e89b-42d3-a456-426614174002", mission="123e4567-e89b-42d3-a456-426614174003", approvalId="123e4567-e89b-42d3-a456-426614174004";
const digest=(s:string)=>"sha256:"+createHash("sha256").update(s).digest("hex");
const evidenceContent="reviewed evidence: worker did not execute the command", evidenceDigest=digest(evidenceContent), actionDigest=digest("original action"), payloadDigest=digest("original command payload");
const nowMs=Date.parse("2026-12-18T20:00:00.000Z");
function base():ResumeGateInput { return { nowMs, authenticatedOperatorId:operator,
 ledger:{ledgerKey:"a".repeat(64),commandId:command,workerId:worker,missionId:mission,status:"reserved",actionDigest,commandPayloadDigest:payloadDigest,idempotencyConflict:false,approvalIdAlreadyUsed:false},
 recovery:{decision:"reconcile",reason:"stale_without_result"},
 reconciliation:{resolution:"confirm_not_executed",actorId:operator,ledgerKey:"a".repeat(64),commandId:command,workerId:worker,missionId:mission,actionDigest,evidenceDigests:[evidenceDigest]},
 evidenceArtifacts:[{digest:evidenceDigest,content:evidenceContent}],
 proposedResume:{actionDigest,originalCommandDigest:payloadDigest,commandPayloadDigest:payloadDigest} }; }
function approval(overrides:Partial<NonNullable<ResumeGateInput["approval"]>>={}) { return {approvalId,actorId:operator,actionDigest,approvedAt:"2026-12-18T20:00:00.000Z",expiresAt:"2026-12-18T20:04:00.000Z",...overrides}; }
test("passes checks but waits for separate approval",()=>assert.deepEqual(evaluateResumeGate(base()),{status:"ready_for_approval",resumeActionDigest:actionDigest,dispatchAllowed:false}));
test("valid approval produces proposal only, never dispatch permission",()=>assert.deepEqual(evaluateResumeGate({...base(),approval:approval()}),{status:"proposal",resumeActionDigest:actionDigest,approvalId,dispatchAllowed:false}));
test("blocks terminal, non-reconcilable and non-confirmation decisions",()=>{const x=base();assert.equal(evaluateResumeGate({...x,ledger:{...x.ledger,status:"completed"}}).status,"blocked");assert.equal(evaluateResumeGate({...x,recovery:{decision:"wait",reason:"within_lease"}}).status,"blocked");assert.equal(evaluateResumeGate({...x,reconciliation:{...x.reconciliation,resolution:"confirm_completed"}}).status,"blocked");});
test("blocks altered action, payload and idempotency conflict",()=>{const x=base();assert.equal(evaluateResumeGate({...x,proposedResume:{...x.proposedResume,actionDigest:digest("changed")}}).status,"blocked");assert.equal(evaluateResumeGate({...x,proposedResume:{...x.proposedResume,commandPayloadDigest:digest("changed")}}).status,"blocked");assert.equal(evaluateResumeGate({...x,ledger:{...x.ledger,idempotencyConflict:true}}).status,"blocked");});
test("blocks tampered evidence and operator mismatch",()=>{const x=base();assert.equal(evaluateResumeGate({...x,evidenceArtifacts:[{digest:evidenceDigest,content:"tampered"}]}).status,"blocked");assert.equal(evaluateResumeGate({...x,reconciliation:{...x.reconciliation,actorId:worker}}).status,"blocked");});
test("blocks wrong approval actor, digest, expiry and replay",()=>{const x=base();assert.equal(evaluateResumeGate({...x,approval:approval({actorId:worker})}).status,"blocked");assert.equal(evaluateResumeGate({...x,approval:approval({actionDigest:digest("other")})}).status,"blocked");assert.equal(evaluateResumeGate({...x,approval:approval({expiresAt:"2026-12-18T19:59:59.000Z"})}).status,"blocked");assert.equal(evaluateResumeGate({...x,ledger:{...x.ledger,approvalIdAlreadyUsed:true},approval:approval()}).status,"blocked");});
