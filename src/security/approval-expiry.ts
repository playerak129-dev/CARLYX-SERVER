export const DEFAULT_APPROVAL_TTL_MS = 5 * 60_000;
export const MAX_APPROVAL_TTL_MS = 15 * 60_000;

/**
 * Resolve a short-lived approval expiry. Missing expiries default to five
 * minutes; callers cannot create already-expired or long-lived approvals.
 */
export function resolveApprovalExpiry(value?: string, now = new Date()): string {
  const expiry = value === undefined
    ? new Date(now.getTime() + DEFAULT_APPROVAL_TTL_MS)
    : new Date(value);
  const timestamp = expiry.getTime();
  if (!Number.isFinite(timestamp) || timestamp <= now.getTime()) {
    throw new Error("Approval expiry must be a valid future date.");
  }
  if (timestamp > now.getTime() + MAX_APPROVAL_TTL_MS) {
    throw new Error("Approval expiry cannot be more than 15 minutes in the future.");
  }
  return expiry.toISOString();
}
