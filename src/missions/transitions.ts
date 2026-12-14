import type { MissionStatus } from "./types.js";

const TRANSITIONS: Record<MissionStatus, readonly MissionStatus[]> = {
  created: ["interviewing", "planned", "paused", "failed"],
  interviewing: ["planned", "paused", "blocked", "failed"],
  planned: ["awaiting_approval", "running", "paused", "blocked", "failed"],
  awaiting_approval: ["running", "paused", "blocked", "failed"],
  running: ["verifying", "paused", "blocked", "failed"],
  verifying: ["running", "completed", "paused", "blocked", "failed"],
  completed: [],
  paused: ["interviewing", "planned", "awaiting_approval", "running", "blocked", "failed"],
  blocked: ["interviewing", "planned", "paused", "failed"],
  failed: [],
};

export interface TransitionPolicy {
  approvalRequired: boolean;
  approvalGranted: boolean;
}

export type TransitionResult =
  | { allowed: true }
  | { allowed: false; reason: string };

/**
 * Pure authorization guard. The API layer must call this before persisting
 * any status change; a model-generated plan is never an authorization token.
 */
export function checkMissionTransition(
  from: MissionStatus,
  to: MissionStatus,
  policy: TransitionPolicy,
): TransitionResult {
  if (!TRANSITIONS[from].includes(to)) {
    return { allowed: false, reason: `Transition ${from} -> ${to} is not permitted.` };
  }

  if (to === "running" && policy.approvalRequired && !policy.approvalGranted) {
    return { allowed: false, reason: "Explicit user approval is required before execution." };
  }

  return { allowed: true };
}
