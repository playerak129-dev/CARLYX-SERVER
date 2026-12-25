import test from "node:test";
import assert from "node:assert/strict";
import { prepareWorkerDispatch } from "./dispatcher.js";
import { issueCoreAuthorizationProof } from "../engine/authorization-capability.js";
import type { RegisteredWorker } from "./registry.js";

const now = Date.parse("2026-12-18T20:00:00.000Z");
const worker: RegisteredWorker = {
  id: "123e4567-e89b-42d3-a456-426614174000",
  kind: "browser",
  environment: "browser",
  state: "ready",
  scopes: ["browser.read"],
  lastSeenAt: new Date(now).toISOString(),
};
const action = {
  missionId: "123e4567-e89b-42d3-a456-426614174001",
  actionId: "123e4567-e89b-42d3-a456-426614174002",
  actionDigest: "sha256:" + "a".repeat(64),
  idempotencyKey: "mission-action-1",
  authorizationProof: issueCoreAuthorizationProof({ missionId: "123e4567-e89b-42d3-a456-426614174001", actionId: "123e4567-e89b-42d3-a456-426614174002", actionDigest: "sha256:" + "a".repeat(64), idempotencyKey: "mission-action-1" }),
  environment: "browser" as const,
  command: "browser.extract_text" as const,
  parameters: { url: "https://docs.example.test/" },
};

test("prepares a short-lived command for a healthy scoped worker", () => {
  const result = prepareWorkerDispatch(action, [worker], now);
  assert.equal(result.dispatchable, true);
  if (!result.dispatchable) return;
  assert.equal(result.command.workerId, worker.id);
  assert.equal(result.command.command, "browser.extract_text");
  assert.equal(Date.parse(result.command.expiresAt) - now, 60_000);
  assert.deepEqual(result.command.requiredScopes, ["browser.read"]);
});

test("rejects actions that have not passed Core authorization", () => {
  const result = prepareWorkerDispatch({ ...action, authorizationProof: Object.freeze({}) }, [worker], now);
  assert.deepEqual(result, { dispatchable: false, reason: "action_not_authorized" });
});

test("does not route commands to the wrong environment", () => {
  const result = prepareWorkerDispatch({ ...action, environment: "android_device" }, [worker], now);
  assert.deepEqual(result, { dispatchable: false, reason: "environment_mismatch" });
});

test("does not dispatch without a worker holding the required scope", () => {
  const result = prepareWorkerDispatch(action, [{ ...worker, scopes: [] }], now);
  assert.deepEqual(result, { dispatchable: false, reason: "missing_scope" });
});

test("rejects unsupported command names", () => {
  const result = prepareWorkerDispatch({ ...action, command: "browser.click" } as never, [worker], now);
  assert.deepEqual(result, { dispatchable: false, reason: "command_not_supported" });
});


test("rejects a structurally approved action without a Core-issued proof", () => {
  const { authorizationProof: _proof, ...untrusted } = action;
  const result = prepareWorkerDispatch({ ...untrusted, authorizationState: "approved" } as never, [worker], now);
  assert.deepEqual(result, { dispatchable: false, reason: "action_not_authorized" });
});
