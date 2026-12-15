import test from "node:test";
import assert from "node:assert/strict";
import { evaluateAction } from "./policy.js";
const action = (command: string, risk: "read_only" | "reversible" | "sensitive" | "irreversible" = "read_only") => ({ id: "a1", title: "test", risk, command, parameters: {}, idempotencyKey: "idem-1", digest: "sha256:test" });
test("allows explicitly classified read-only commands without approval", () => { assert.deepEqual(evaluateAction(action("inspect_status")), { allowed: true, requiresApproval: false }); });
test("requires approval for allowlisted reversible actions", () => { assert.deepEqual(evaluateAction(action("open_app", "reversible")), { allowed: true, requiresApproval: true }); });
test("blocks unknown commands regardless of model classification", () => { assert.equal(evaluateAction(action("run_shell", "read_only")).allowed, false); });
test("blocks mismatched risk classifications", () => { assert.equal(evaluateAction(action("open_app", "read_only")).allowed, false); });
