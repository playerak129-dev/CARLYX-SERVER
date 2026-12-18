import test from "node:test";
import assert from "node:assert/strict";
import { evaluateLedgerRecovery } from "./recovery.js";

const now = Date.parse("2026-12-18T14:00:00.000Z");

test("waits while a reserved command is inside its lease", () => {
  assert.deepEqual(evaluateLedgerRecovery({
    status: "reserved", createdAt: new Date(now - 20_000).toISOString(), hasResult: false,
  }, now), { decision: "wait", reason: "within_lease" });
});

test("requires reconciliation for stale or accepted commands without results", () => {
  assert.deepEqual(evaluateLedgerRecovery({
    status: "reserved", createdAt: new Date(now - 120_000).toISOString(), hasResult: false,
  }, now), { decision: "reconcile", reason: "stale_without_result" });
  assert.deepEqual(evaluateLedgerRecovery({
    status: "accepted", createdAt: new Date(now - 5_000).toISOString(), hasResult: false,
  }, now), { decision: "reconcile", reason: "accepted_without_result" });
});

test("reconciles accepted acknowledgements instead of treating them as terminal", () => {\n  assert.deepEqual(evaluateLedgerRecovery({\n    status: "accepted", createdAt: new Date(now - 5_000).toISOString(),\n    completedAt: new Date(now - 1_000).toISOString(), hasResult: true,\n  }, now), { decision: "reconcile", reason: "accepted_pending_completion" });\n});\n\ntest("accepts only internally consistent terminal records", () => {
  assert.deepEqual(evaluateLedgerRecovery({
    status: "completed", createdAt: new Date(now - 10_000).toISOString(),
    completedAt: new Date(now - 1_000).toISOString(), hasResult: true,
  }, now), { decision: "terminal", outcome: "completed" });
  assert.deepEqual(evaluateLedgerRecovery({
    status: "failed", createdAt: new Date(now - 10_000).toISOString(), hasResult: false,
  }, now), { decision: "invalid", reason: "inconsistent_record" });
});

test("rejects invalid timestamps and contradictory records", () => {
  assert.deepEqual(evaluateLedgerRecovery({
    status: "reserved", createdAt: "not-a-date", hasResult: false,
  }, now), { decision: "invalid", reason: "invalid_timestamp" });
  assert.deepEqual(evaluateLedgerRecovery({
    status: "reserved", createdAt: new Date(now - 1_000).toISOString(),
    completedAt: new Date(now).toISOString(), hasResult: false,
  }, now), { decision: "invalid", reason: "inconsistent_record" });
});
