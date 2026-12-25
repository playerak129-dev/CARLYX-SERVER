import type { AdapterRegistry } from "../adapters/registry.js";
import type { ApprovedAction } from "../adapters/types.js";
import type { ActionVerifier, ApprovalGate, CheckpointStore, MissionPlan } from "./contracts.js";
import { evaluateAction } from "./policy.js";
import { computeActionDigest } from "./digest.js";
import { issueCoreAuthorizationProof } from "./authorization-capability.js";
export interface RunnerResult { missionId: string; completed: string[]; blocked: Array<{ actionId: string; reason: string }>; failed: Array<{ actionId: string; reason: string }>; }
export class MissionRunner {
  constructor(private readonly adapters: AdapterRegistry, private readonly checkpoints: CheckpointStore, private readonly approvals: ApprovalGate, private readonly verifier: ActionVerifier) {}
  async run(plan: MissionPlan, adapterId: string): Promise<RunnerResult> {
    const adapter = this.adapters.get(adapterId);
    if (!adapter) throw new Error("Unknown execution adapter: " + adapterId);
    const status = await adapter.status();
    if (status.availability !== "ready") return { missionId: plan.missionId, completed: [], blocked: plan.steps.map(step => ({ actionId: step.id, reason: "Adapter unavailable: " + status.message })), failed: [] };
    const result: RunnerResult = { missionId: plan.missionId, completed: [], blocked: [], failed: [] };
    for (const action of plan.steps) {
      const prior = await this.checkpoints.get(plan.missionId, action.id);
      if (prior?.status === "succeeded") { result.completed.push(action.id); continue; }
      if (prior?.status === "running") { result.blocked.push({ actionId: action.id, reason: "Previous execution is unresolved; reconcile before retrying." }); continue; }
      if (computeActionDigest(plan.missionId, action) !== action.digest) {
        const reason = "Action digest does not match its canonical payload; approval cannot be trusted.";
        await this.save(plan.missionId, action.id, "blocked", prior?.attempts ?? 0, reason);
        result.blocked.push({ actionId: action.id, reason });
        continue;
      }
      const policy = evaluateAction(action);
      if (!policy.allowed) {
        await this.save(plan.missionId, action.id, "blocked", prior?.attempts ?? 0, policy.reason);
        result.blocked.push({ actionId: action.id, reason: policy.reason }); continue;
      }
      const attempts = (prior?.attempts ?? 0) + 1;
      const claimed = await this.checkpoints.claimRunning(plan.missionId, action.id, attempts);
      if (!claimed) {
        const reason = "Another runner already owns this action checkpoint; duplicate execution prevented.";
        result.blocked.push({ actionId: action.id, reason });
        continue;
      }
      let approvalId: string | undefined;
      if (policy.requiresApproval) {
        const approval = await this.approvals.consume({ missionId: plan.missionId, actionDigest: action.digest });
        if (!approval.approved || !approval.approvalId) {
          const reason = "Explicit approval for this exact action is required.";
          await this.save(plan.missionId, action.id, "awaiting_approval", attempts, reason);
          result.blocked.push({ actionId: action.id, reason }); continue;
        }
        approvalId = approval.approvalId;
      }
      try {
        // Mint only after digest, policy, checkpoint ownership, and any required
        // one-time approval have all been checked by Core.
        const authorizationProof = issueCoreAuthorizationProof({
          missionId: plan.missionId,
          actionId: action.id,
          actionDigest: action.digest,
          idempotencyKey: action.idempotencyKey,
        });
        const approvedAction: ApprovedAction = { actionId: action.id, missionId: plan.missionId, ...(approvalId ? { approvalId } : {}), actionDigest: action.digest, command: action.command, parameters: action.parameters, idempotencyKey: action.idempotencyKey, authorizationProof };
        const execution = await adapter.execute(approvedAction);
        const verification = await this.verifier.verify({ action, adapterId, accepted: execution.accepted, ...(execution.evidence ? { workerEvidence: execution.evidence } : {}) });
        if (!execution.accepted || !verification.verified) {
          const reason = verification.reason ?? execution.reason ?? "Execution outcome could not be verified.";
          await this.save(plan.missionId, action.id, "failed", attempts, reason);
          result.failed.push({ actionId: action.id, reason }); continue;
        }
        await this.save(plan.missionId, action.id, "succeeded", attempts, undefined, verification.evidence);
        result.completed.push(action.id);
      } catch (error) {
        const reason = error instanceof Error ? error.message : "Unknown execution failure.";
        await this.save(plan.missionId, action.id, "failed", attempts, reason);
        result.failed.push({ actionId: action.id, reason });
      }
    }
    return result;
  }
  private async save(missionId: string, actionId: string, status: "awaiting_approval" | "running" | "succeeded" | "failed" | "blocked", attempts: number, reason?: string, evidence?: string): Promise<void> {
    await this.checkpoints.save({ missionId, actionId, status, attempts, updatedAt: new Date().toISOString(), ...(reason ? { reason } : {}), ...(evidence ? { evidence } : {}) });
  }
}
