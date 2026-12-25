import type { ApprovedAction } from "../adapters/types.js";
export type ActionRisk = "read_only" | "reversible" | "sensitive" | "irreversible";
export interface PlannedAction { id: string; title: string; risk: ActionRisk; command: string; parameters: Record<string, unknown>; idempotencyKey: string; digest: string; }
export interface MissionPlan { missionId: string; summary: string; steps: PlannedAction[]; createdAt: string; }
export interface MissionPlanner { createPlan(input: { missionId: string; goal: string }): Promise<MissionPlan>; }
export interface ExecutionCheckpoint { missionId: string; actionId: string; status: "pending" | "awaiting_approval" | "running" | "succeeded" | "failed" | "blocked"; attempts: number; updatedAt: string; evidence?: string; reason?: string; }
export interface CheckpointStore { save(checkpoint: ExecutionCheckpoint): Promise<void>; get(missionId: string, actionId: string): Promise<ExecutionCheckpoint | null>; claimRunning(missionId: string, actionId: string, attempts: number): Promise<boolean>; }
export interface ApprovalGate { consume(input: { missionId: string; actionDigest: string }): Promise<{ approved: boolean; approvalId?: string }>; }
export interface ActionVerifier { verify(input: { action: PlannedAction; adapterId: string; accepted: boolean; workerEvidence?: { kind: "url" | "sha256" | "text"; value: string } }): Promise<{ verified: boolean; evidence?: string; reason?: string }>; }
export interface ActionExecutionRequest { action: PlannedAction; approvedAction: ApprovedAction; }
