import { randomUUID } from "node:crypto";
import { checkMissionTransition } from "./transitions.js";
import type { ApprovalRepository, MissionRepository } from "./repository.js";
import type { Mission, MissionEvent, MissionStatus } from "./types.js";

export class MissionService {
  constructor(
    private readonly missions: MissionRepository,
    private readonly approvals: ApprovalRepository,
  ) {}

  async create(goal: string, metadata: Record<string, unknown> = {}): Promise<Mission> {
    const normalizedGoal = goal.trim();
    if (normalizedGoal.length < 1 || normalizedGoal.length > 10000) {
      throw new Error('Mission goal must contain between 1 and 10000 characters.');
    }
    const now = new Date().toISOString();
    const id = randomUUID();
    const event: MissionEvent = {
      id: randomUUID(), missionId: id, type: 'mission.created',
      toStatus: 'created', occurredAt: now, reason: 'Mission created', actorType: 'system',
    };
    return this.missions.createWithEvent({
      id, goal: normalizedGoal, approvalRequired: true, createdAt: now, metadata, event,
    });
  }

  async transition(input: {
    missionId: string; toStatus: MissionStatus; expectedVersion: number;
    reason?: string; actionDigest?: string; actorId?: string; actorType?: 'user' | 'system' | 'agent';
  }): Promise<Mission> {
    const mission = await this.missions.findById(input.missionId);
    if (!mission) throw new Error('Mission not found.');
    if (mission.version !== input.expectedVersion) {
      throw new Error('Mission changed since it was read; reload before retrying.');
    }
    let approvalGranted = false;
    if (input.toStatus === 'running' && mission.approvalRequired) {
      if (!input.actionDigest) throw new Error('An action digest is required for approval.');
      approvalGranted = await this.approvals.isApproved({
        missionId: mission.id, actionDigest: input.actionDigest, now: new Date().toISOString(),
      });
    }
    const policy = checkMissionTransition(mission.status, input.toStatus, {
      approvalRequired: mission.approvalRequired, approvalGranted,
    });
    if (!policy.allowed) throw new Error(policy.reason);
    const now = new Date().toISOString();
    const event: MissionEvent = {
      id: randomUUID(), missionId: mission.id, type: 'mission.status_changed',
      fromStatus: mission.status, toStatus: input.toStatus, occurredAt: now,
      reason: input.reason, actorType: input.actorType ?? 'system', actorId: input.actorId,
    };
    return this.missions.changeStatus({
      missionId: mission.id, expectedVersion: mission.version,
      fromStatus: mission.status, toStatus: input.toStatus,
      reason: input.reason, approvalActionDigest: input.actionDigest, event,
    });
  }
}