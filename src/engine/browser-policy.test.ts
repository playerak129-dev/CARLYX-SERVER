import test from "node:test";
import assert from "node:assert/strict";
import { evaluateAction } from "./policy.js";
import { computeActionDigest } from "./digest.js";
import type { PlannedAction } from "./contracts.js";

function planned(command: string, risk: PlannedAction["risk"], parameters: Record<string, unknown>): PlannedAction {
  const action: PlannedAction = { id: "browser-action", title: "Browser fixture action", risk, command, parameters, idempotencyKey: "browser-idem", digest: "" };
  action.digest = computeActionDigest("browser-mission", action);
  return action;
}

test("browser navigation and text reads are read-only allowlisted commands", () => {
  assert.deepEqual(evaluateAction(planned("browser_navigate", "read_only", { url: "http://127.0.0.1:3000/" })), { allowed: true, requiresApproval: false });
  assert.deepEqual(evaluateAction(planned("browser_read_text", "read_only", { url: "http://127.0.0.1:3000/", selector: "#heading" })), { allowed: true, requiresApproval: false });
});

test("browser click requires explicit approval", () => {
  assert.deepEqual(evaluateAction(planned("browser_click", "reversible", { url: "http://127.0.0.1:3000/", selector: "#continue" })), { allowed: true, requiresApproval: true });
});

test("browser policy rejects malformed URLs, selectors, and unknown commands", () => {
  assert.equal(evaluateAction(planned("browser_navigate", "read_only", { url: "javascript:alert(1)" })).allowed, false);
  assert.equal(evaluateAction(planned("browser_read_text", "read_only", { url: "http://127.0.0.1:3000/", selector: "" })).allowed, false);
  assert.equal(evaluateAction(planned("browser_click", "read_only", { url: "http://127.0.0.1:3000/", selector: "#x" })).allowed, false);
  assert.equal(evaluateAction(planned("browser_eval", "read_only", {})).allowed, false);
});
