import test from "node:test";
import assert from "node:assert/strict";
import { commandPayloadDigest, stableWorkerPayloadDigest, validateWorkerCommand, validateWorkerResult, type WorkerCommand } from "./protocol.js";

const now = Date.parse("2026-12-18T12:00:00.000Z");
const command: WorkerCommand = {
  protocolVersion: 1,
  commandId: "11111111-1111-4111-8111-111111111111",
  workerId: "22222222-2222-4222-8222-222222222222",
  missionId: "33333333-3333-4333-8333-333333333333",
  actionId: "44444444-4444-4444-8444-444444444444",
  actionDigest: "sha256:" + "a".repeat(64),
  idempotencyKey: "mission-action-1",
  command: "inspect_page",
  parameters: { url: "https://example.com" },
  issuedAt: "2026-12-18T12:00:00.000Z",
  expiresAt: "2026-12-18T12:01:00.000Z",
  requiredScopes: ["browser:inspect"],
};

test("accepts a valid bounded worker command", () => {
  assert.deepEqual(validateWorkerCommand(command, now), command);
  assert.match(commandPayloadDigest(command), /^sha256:[a-f0-9]{64}$/);
});

test("rejects expired commands and unsupported protocol versions", () => {
  assert.throws(() => validateWorkerCommand({ ...command, expiresAt: "2026-12-18T11:59:00.000Z" }, now), /expired_or_invalid_window/);
  assert.throws(() => validateWorkerCommand({ ...command, protocolVersion: 2 }, now), /version_unsupported/);
});

test("rejects malformed identities, unknown fields, and oversized envelopes", () => {
  assert.throws(() => validateWorkerCommand({ ...command, workerId: "not-a-uuid" }, now), /invalid_identifier/);
  assert.throws(() => validateWorkerCommand({ ...command, unexpected: true }, now), /unknown_fields/);
  assert.throws(() => validateWorkerCommand({ ...command, parameters: { blob: "x".repeat(20_000) } }, now), /invalid_size/);
});

test("rejects duplicated scopes and action digests with wrong shape", () => {
  assert.throws(() => validateWorkerCommand({ ...command, requiredScopes: ["browser:inspect", "browser:inspect"] }, now), /invalid_scopes/);
  assert.throws(() => validateWorkerCommand({ ...command, actionDigest: "sha256:bad" }, now), /invalid_digest/);
});

test("accepts result only when worker, command and action digest match", () => {
  const result = {
    protocolVersion: 1,
    commandId: command.commandId,
    workerId: command.workerId,
    actionDigest: command.actionDigest,
    status: "completed",
    startedAt: "2026-12-18T12:00:01.000Z",
    finishedAt: "2026-12-18T12:00:03.000Z",
    durationMs: 2000,
    evidence: { kind: "url", value: "https://example.com/" },
  } as const;
  assert.deepEqual(validateWorkerResult(result, command), result);
  assert.throws(() => validateWorkerResult({ ...result, workerId: "55555555-5555-4555-8555-555555555555" }, command), /identity_or_digest_mismatch/);
});

test("rejects unsafe evidence URLs and unknown result fields", () => {
  const result = {
    protocolVersion: 1,
    commandId: command.commandId,
    workerId: command.workerId,
    actionDigest: command.actionDigest,
    status: "completed",
    startedAt: "2026-12-18T12:00:01.000Z",
    finishedAt: "2026-12-18T12:00:03.000Z",
    durationMs: 2000,
    evidence: { kind: "url", value: "javascript:alert(1)" },
  };
  assert.throws(() => validateWorkerResult(result, command), /invalid_evidence/);
  assert.throws(() => validateWorkerResult({ ...result, evidence: undefined, debug: "extra" }, command), /unknown_fields/);
});


test("canonical payload digests ignore nested object insertion order", () => {
  const left = { ...command, parameters: { nested: { z: 1, a: 2 }, list: [1, 2] } };
  const right = { ...command, parameters: { list: [1, 2], nested: { a: 2, z: 1 } } };
  assert.equal(commandPayloadDigest(left), commandPayloadDigest(right));
  assert.equal(stableWorkerPayloadDigest(left), stableWorkerPayloadDigest(right));
});

test("stable action digest is independent of worker, command ID and timestamps", () => {
  const reselected = {
    ...command,
    workerId: "55555555-5555-4555-8555-555555555555",
    commandId: "66666666-6666-4666-8666-666666666666",
    issuedAt: "2026-12-18T12:00:10.000Z",
    expiresAt: "2026-12-18T12:01:10.000Z",
  };
  assert.equal(stableWorkerPayloadDigest(command), stableWorkerPayloadDigest(reselected));
  assert.notEqual(commandPayloadDigest(command), commandPayloadDigest(reselected));
});

test("rejects idempotency keys longer than the durable database column", () => {
  assert.throws(() => validateWorkerCommand({ ...command, idempotencyKey: "x".repeat(129) }, now), /invalid_fields/);
});

test("rejects unknown nested evidence fields", () => {
  const result = {
    protocolVersion: 1, commandId: command.commandId, workerId: command.workerId,
    actionDigest: command.actionDigest, status: "completed",
    startedAt: "2026-12-18T12:00:01.000Z", finishedAt: "2026-12-18T12:00:03.000Z",
    durationMs: 2000, evidence: { kind: "text", value: "ok", injected: true },
  };
  assert.throws(() => validateWorkerResult(result, command), /invalid_evidence/);
});
