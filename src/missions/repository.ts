import type { Mission, MissionEvent, MissionStatus, MissionStep } from "./types.js";

/**
 * Persistence boundary for the mission domain.
 * Implementations must transact status changes with event insertion.
 * Compare-and-swap using Mission.version prevents lost updates.
 */
export interface CreateMissionInput {
  id: string;
  goal: string;
  approvalRequired: boolean;
  createdAt: string;
  metadata?: Record<string, unknown>;
}

export interface ChangeMissionStatusInput {
  missionId: string;
  expectedVersion: number;
  fromStatus: MissionStatus;
  toStatus: MissionStatus;
  reason?: string;
  approvalActionDigest?: string;
  event: MissionEvent;
}

export interface MissionRepository {
  createWithEvent(input: CreateMissionInput & { event: MissionEvent }): Promise<Mission>;
  findById(id: string): Promise<Mission | null>;
  list(input: { limit: number; cursor?: string; status?: MissionStatus }): Promise<{ items: Mission[]; nextCursor?: string }>;
  /** Must atomically verify and consume an approval when moving a protected mission to running. */
  changeStatus(input: ChangeMissionStatusInput): Promise<Mission>;
  replaceSteps(missionId: string, steps: MissionStep[]): Promise<void>;
  appendEvent(event: MissionEvent): Promise<void>;
  listEvents(missionId: string, limit: number): Promise<MissionEvent[]>;
}

export interface ApprovalRepository {
  recordDecision(input: {
    id: string; missionId: string; actionDigest: string;
    decision: 'approved' | 'rejected'; decidedBy: string; expiresAt?: string;
  }): Promise<void>;
  isApproved(input: { missionId: string; actionDigest: string; now: string }): Promise<boolean>;
}