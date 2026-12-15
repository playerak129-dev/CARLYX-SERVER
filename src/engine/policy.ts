import type { PlannedAction } from "./contracts.js";
const SAFE_READ_COMMANDS = new Set(["inspect_status", "list_items", "read_text", "capture_screenshot"]);
const REVERSIBLE_COMMANDS = new Set(["open_app", "navigate", "create_local_draft"]);
export type PolicyDecision = { allowed: true; requiresApproval: boolean } | { allowed: false; reason: string };
export function evaluateAction(action: PlannedAction): PolicyDecision {
  if (!action.id || !action.idempotencyKey || !action.digest) return { allowed: false, reason: "Action identity, idempotency key, and digest are mandatory." };
  if (SAFE_READ_COMMANDS.has(action.command)) return action.risk === "read_only" ? { allowed: true, requiresApproval: false } : { allowed: false, reason: "Command risk classification does not match the read-only allowlist." };
  if (REVERSIBLE_COMMANDS.has(action.command)) return action.risk === "reversible" ? { allowed: true, requiresApproval: true } : { allowed: false, reason: "Command risk classification does not match the reversible allowlist." };
  return { allowed: false, reason: "Command is not allowlisted. Deny-by-default policy blocked it." };
}
