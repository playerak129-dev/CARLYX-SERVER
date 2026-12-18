import type { PlannedAction } from "./contracts.js";

const SAFE_READ_COMMANDS = new Set(["inspect_status", "list_items", "read_text", "capture_screenshot", "browser_navigate", "browser_read_text"]);
const REVERSIBLE_COMMANDS = new Set(["open_app", "navigate", "create_local_draft", "browser_click"]);
export type PolicyDecision = { allowed: true; requiresApproval: boolean } | { allowed: false; reason: string };

function validParameters(action: PlannedAction): boolean {
  const p = action.parameters;
  const keys = Object.keys(p).sort().join(",");
  if (["inspect_status", "list_items", "capture_screenshot"].includes(action.command)) return keys === "";
  if (action.command === "read_text") return keys === "resourceId" && typeof p.resourceId === "string" && p.resourceId.length > 0 && p.resourceId.length <= 256;
  if (action.command === "open_app") return keys === "packageName" && typeof p.packageName === "string" && /^[A-Za-z0-9_.]{3,255}$/.test(p.packageName);
  if (action.command === "browser_read_text" || action.command === "browser_click") {
    if (keys !== "selector,url" || typeof p.selector !== "string" || p.selector.trim().length === 0 || p.selector.length > 500 || typeof p.url !== "string" || p.url.length > 2048) return false;
    try {
      const url = new URL(p.url);
      const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
      return (url.protocol === "https:" || (url.protocol === "http:" && local)) && !url.username && !url.password;
    } catch { return false; }
  }
  if (action.command === "browser_navigate") {
    if (keys !== "url" || typeof p.url !== "string" || p.url.length > 2048) return false;
    try {
      const url = new URL(p.url);
      const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
      return (url.protocol === "https:" || (url.protocol === "http:" && local)) && !url.username && !url.password;
    } catch { return false; }
  }
  if (action.command === "navigate") {
    if (keys !== "url" || typeof p.url !== "string" || p.url.length > 2048) return false;
    try { const url = new URL(p.url); return url.protocol === "https:" && !url.username && !url.password; } catch { return false; }
  }
  if (action.command === "create_local_draft") return keys === "content,title" && typeof p.title === "string" && p.title.length >= 1 && p.title.length <= 200 && typeof p.content === "string" && p.content.length <= 5000;
  return false;
}

export function evaluateAction(action: PlannedAction): PolicyDecision {
  if (!action.id || action.id.length > 200 || !action.idempotencyKey || action.idempotencyKey.length > 200 || !action.digest) {
    return { allowed: false, reason: "Action identity, idempotency key, and digest are mandatory and bounded." };
  }
  if (!validParameters(action)) return { allowed: false, reason: "Action parameters do not match the strict command schema." };
  if (SAFE_READ_COMMANDS.has(action.command)) return action.risk === "read_only" ? { allowed: true, requiresApproval: false } : { allowed: false, reason: "Command risk classification does not match the read-only allowlist." };
  if (REVERSIBLE_COMMANDS.has(action.command)) return action.risk === "reversible" ? { allowed: true, requiresApproval: true } : { allowed: false, reason: "Command risk classification does not match the reversible allowlist." };
  return { allowed: false, reason: "Command is not allowlisted. Deny-by-default policy blocked it." };
}
