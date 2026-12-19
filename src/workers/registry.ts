import type { EnvironmentKind } from "../adapters/types.js";

export type WorkerKind = "browser" | "android";
export type WorkerState = "ready" | "offline" | "revoked" | "unhealthy";
export interface RegisteredWorker {
  id: string; kind: WorkerKind; environment: EnvironmentKind; state: WorkerState;
  scopes: string[]; lastSeenAt: string;
}
export interface WorkerTargetRequest { environment: EnvironmentKind; requiredScopes: string[]; }
export type WorkerSelection =
  | { selected: true; worker: RegisteredWorker }
  | { selected: false; reason: "no_matching_worker" | "worker_not_healthy" | "missing_scope" };

/** Deterministic Core-owned selection. Planner output is never an authority. */
export function selectWorkerTarget(workers: readonly RegisteredWorker[], request: WorkerTargetRequest, now = Date.now(), maxHeartbeatAgeMs = 90_000): WorkerSelection {
  const matching = workers.filter(worker => worker.environment === request.environment);
  if (matching.length === 0) return { selected: false, reason: "no_matching_worker" };
  const healthy = matching.filter(worker => worker.state === "ready" &&
    Number.isFinite(Date.parse(worker.lastSeenAt)) &&
    Date.parse(worker.lastSeenAt) <= now + 30_000 &&
    now - Date.parse(worker.lastSeenAt) <= maxHeartbeatAgeMs);
  if (healthy.length === 0) return { selected: false, reason: "worker_not_healthy" };
  const scoped = healthy.filter(worker => request.requiredScopes.every(scope => worker.scopes.includes(scope)));
  if (scoped.length === 0) return { selected: false, reason: "missing_scope" };
  scoped.sort((a, b) => a.id.localeCompare(b.id));
  return { selected: true, worker: scoped[0]! };
}
