import { createHash } from "node:crypto";
import type { PlannedAction } from "./contracts.js";

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  const object = value as Record<string, unknown>;
  return "{" + Object.keys(object).sort().map(key => JSON.stringify(key) + ":" + canonical(object[key])).join(",") + "}";
}

export function computeActionDigest(missionId: string, action: Omit<PlannedAction, "digest"> | PlannedAction): string {
  const { digest: _ignored, ...payload } = action as PlannedAction;
  const serialized = canonical({ missionId, action: payload });
  return "sha256:" + createHash("sha256").update(serialized, "utf8").digest("hex");
}

export function sealAction(missionId: string, action: Omit<PlannedAction, "digest">): PlannedAction {
  return { ...action, digest: computeActionDigest(missionId, action) };
}
