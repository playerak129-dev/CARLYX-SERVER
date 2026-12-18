export const MISSION_STATUSES = [
  "created",
  "interviewing",
  "planned",
  "awaiting_approval",
  "running",
  "verifying",
  "completed",
  "paused",
  "blocked",
  "failed",
] as const;

export type MissionStatus = (typeof MISSION_STATUSES)[number];

export interface MissionStep {
  id: string;
  title: string;
  status: "pending" | "running" | "succeeded" | "failed" | "skipped";
  attempts: number;
}

export interface Mission {
  id: string;
  goal: string;
  status: MissionStatus;
  approvalRequired: boolean;
  approvalGranted: boolean;
  steps: MissionStep[];
  createdAt: string;
  updatedAt: string;
  version: number;
  metadata?: Record<string, unknown>;
}

export interface MissionEvent {
  id: string;
  missionId: string;
  type: "mission.created" | "mission.status_changed";
  fromStatus?: MissionStatus;
  toStatus: MissionStatus;
  occurredAt: string;
  reason?: string;
  actorType: "user" | "system" | "agent";
  actorId?: string;
}
