export type LedgerStatus = "reserved" | "accepted" | "completed" | "failed" | "needs_user";

export interface RecoveryRecord {
  status: LedgerStatus;
  createdAt: string;
  completedAt?: string | null;
  hasResult: boolean;
}

export type RecoveryDecision =
  | { decision: "wait"; reason: "within_lease" }
  | { decision: "reconcile"; reason: "stale_without_result" | "accepted_without_result" | "accepted_pending_completion" }
  | { decision: "terminal"; outcome: "completed" | "failed" | "needs_user" }
  | { decision: "invalid"; reason: "invalid_timestamp" | "inconsistent_record" };

/**
 * Conservative recovery policy. It never re-dispatches a command.
 * Stale or ambiguous work must be reconciled against worker evidence first.
 */
export function evaluateLedgerRecovery(
  record: RecoveryRecord,
  nowMs = Date.now(),
  leaseMs = 90_000,
): RecoveryDecision {
  if (!Number.isSafeInteger(nowMs) || !Number.isSafeInteger(leaseMs) || leaseMs < 1_000) {
    return { decision: "invalid", reason: "invalid_timestamp" };
  }
  const createdAt = Date.parse(record.createdAt);
  if (!Number.isFinite(createdAt) || createdAt > nowMs + 30_000) {
    return { decision: "invalid", reason: "invalid_timestamp" };
  }

  if (record.status === "completed" || record.status === "failed" || record.status === "needs_user") {
    if (!record.hasResult || !record.completedAt || !Number.isFinite(Date.parse(record.completedAt))) {
      return { decision: "invalid", reason: "inconsistent_record" };
    }
    return { decision: "terminal", outcome: record.status };
  }

  if (record.status === "accepted") {
    return record.hasResult && record.completedAt
      ? { decision: "reconcile", reason: "accepted_pending_completion" }
      : record.hasResult || record.completedAt
        ? { decision: "invalid", reason: "inconsistent_record" }
        : { decision: "reconcile", reason: "accepted_without_result" };
  }

  if (record.hasResult || record.completedAt) {
    return { decision: "invalid", reason: "inconsistent_record" };
  }

  return nowMs - createdAt <= leaseMs
    ? { decision: "wait", reason: "within_lease" }
    : { decision: "reconcile", reason: "stale_without_result" };
}
