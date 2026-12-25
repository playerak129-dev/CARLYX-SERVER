import test from "node:test";
import assert from "node:assert/strict";
import { AdapterRegistry } from "../adapters/registry.js";
import type { EnvironmentAdapter } from "../adapters/types.js";
import { MissionRunner } from "./runner.js";
import { sealAction } from "./digest.js";
import { isCoreAuthorizationProofValid } from "./authorization-capability.js";
import type { CheckpointStore, ExecutionCheckpoint, MissionPlan } from "./contracts.js";
function harness(approved: boolean, verified: boolean) {
 const records = new Map<string, ExecutionCheckpoint>();
 const verifiedInputs: Array<{ workerEvidence?: { kind: "url" | "sha256" | "text"; value: string } }> = [];
 const executedActions: Array<{ missionId: string; actionId: string; actionDigest: string; idempotencyKey: string; authorizationProof: object }> = [];
 const checkpoints: CheckpointStore = { async save(value) { records.set(value.actionId, value); }, async get(_missionId, actionId) { return records.get(actionId) ?? null; }, async claimRunning(missionId, actionId, attempts) { const prior = records.get(actionId); if (prior && !["pending", "failed", "awaiting_approval"].includes(prior.status)) return false; records.set(actionId, { missionId, actionId, status: "running", attempts, updatedAt: new Date().toISOString() }); return true; } };
 const adapter: EnvironmentAdapter = { providerId: "test", kind: "android_device", async status() { return { availability: "ready", message: "ready", checkedAt: new Date().toISOString() }; }, async execute(action) { executedActions.push(action); return { accepted: true, reason: "accepted", evidence: { kind: "text" as const, value: "worker page text" } }; } };
 const registry = new AdapterRegistry(); registry.register(adapter);
 const runner = new MissionRunner(registry, checkpoints, { async consume() { return approved ? { approved: true, approvalId: "approval-1" } : { approved: false }; }, }, { async verify(input) { verifiedInputs.push(input); return { verified, ...(verified ? { evidence: "test evidence" } : { reason: "verification failed" }) }; } });
 return { runner, records, verifiedInputs, executedActions };
}
const plan: MissionPlan = { missionId: "mission-1", summary: "test", createdAt: new Date().toISOString(), steps: [sealAction("mission-1", { id: "step-1", title: "Open app", risk: "reversible", command: "open_app", parameters: { packageName: "com.example.app" }, idempotencyKey: "idem-1" })] };
test("runner blocks reversible actions without exact approval", async () => { const h = harness(false, true); const result = await h.runner.run(plan, "test"); assert.equal(result.blocked.length, 1); assert.equal(h.records.get("step-1")?.status, "awaiting_approval"); });
test("runner only marks action complete after verification", async () => { const h = harness(true, true); const result = await h.runner.run(plan, "test"); assert.deepEqual(result.completed, ["step-1"]); assert.equal(h.records.get("step-1")?.status, "succeeded"); });
test("runner does not report success when verification fails", async () => { const h = harness(true, false); const result = await h.runner.run(plan, "test"); assert.equal(result.failed.length, 1); assert.equal(result.completed.length, 0); });

test("runner forwards worker evidence to the independent verifier", async () => { const h = harness(true, true); await h.runner.run(plan, "test"); assert.deepEqual(h.verifiedInputs[0]?.workerEvidence, { kind: "text", value: "worker page text" }); });


test("runner issues a capability bound to the exact action only after approval", async () => {
 const h = harness(true, true);
 await h.runner.run(plan, "test");
 const action = h.executedActions[0]!;
 assert.equal(isCoreAuthorizationProofValid(action.authorizationProof, {
  missionId: action.missionId,
  actionId: action.actionId,
  actionDigest: action.actionDigest,
  idempotencyKey: action.idempotencyKey,
 }), true);
});

test("runner does not issue or forward an authorization capability when approval is missing", async () => {
 const h = harness(false, true);
 await h.runner.run(plan, "test");
 assert.equal(h.executedActions.length, 0);
});
