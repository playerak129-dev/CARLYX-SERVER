import test from "node:test";
import assert from "node:assert/strict";
import { BrowserWorkerAdapter } from "./adapter.js";
import { InMemoryCommandLedger } from "../../workers/ledger.js";
import { issueCoreAuthorizationProof } from "../../engine/authorization-capability.js";
import type { RegisteredWorker } from "../../workers/registry.js";
import type { WorkerCommand, WorkerResult } from "../../workers/protocol.js";
import type { WorkerTransportConfig, WorkerTransportOutcome } from "../../workers/transport.js";

const now = Date.parse("2026-12-21T05:00:00.000Z");
const worker: RegisteredWorker = {
  id: "123e4567-e89b-42d3-a456-426614174000",
  kind: "browser",
  environment: "browser",
  state: "ready",
  scopes: ["browser.read"],
  lastSeenAt: new Date(now).toISOString(),
};
const action = {
  actionId: "123e4567-e89b-42d3-a456-426614174001",
  missionId: "123e4567-e89b-42d3-a456-426614174002",
  actionDigest: "sha256:" + "a".repeat(64),
  idempotencyKey: "mission-navigation-1",
  authorizationProof: issueCoreAuthorizationProof({ missionId: "123e4567-e89b-42d3-a456-426614174002", actionId: "123e4567-e89b-42d3-a456-426614174001", actionDigest: "sha256:" + "a".repeat(64), idempotencyKey: "mission-navigation-1" }),
  command: "navigate",
  parameters: { url: "https://docs.example.test/" },
};
const transport: WorkerTransportConfig = {
  endpoint: "https://worker.example.test/internal/execute",
  bearerToken: "x".repeat(40),
  allowedHosts: ["worker.example.test"],
};

function workerOutcome(command: WorkerCommand, status: WorkerResult["status"] = "completed"): WorkerTransportOutcome {
  const result: WorkerResult = {
    protocolVersion: 1,
    commandId: command.commandId,
    workerId: command.workerId,
    actionDigest: command.actionDigest,
    status,
    startedAt: "2026-12-21T05:00:01.000Z",
    finishedAt: status === "accepted" ? "2026-12-21T05:00:01.000Z" : "2026-12-21T05:00:02.000Z",
    durationMs: status === "accepted" ? 0 : 1000,
    ...(status === "completed" ? { evidence: { kind: "text" as const, value: "CARLYX test page" } } : {}),
  };
  return { ok: true, result };
}

test("bridges an authorized navigation action to browser.extract_text and returns evidence", async () => {
  let sent: WorkerCommand | undefined;
  const adapter = new BrowserWorkerAdapter({
    workers: () => [worker],
    now: () => now,
    ledger: new InMemoryCommandLedger(),
    transport: () => transport,
    send: async command => {
      sent = command;
      return workerOutcome(command);
    },
  });
  const result = await adapter.execute(action);
  assert.equal(result.accepted, true);
  assert.deepEqual(result.evidence, { kind: "text", value: "CARLYX test page" });
  assert.equal(sent?.command, "browser.extract_text");
  assert.deepEqual(sent?.requiredScopes, ["browser.read"]);
  assert.deepEqual(sent?.parameters, { url: "https://docs.example.test/", maxTextBytes: 4096 });
});

test("does not dispatch unsupported commands or malformed navigation parameters", async () => {
  let called = false;
  const adapter = new BrowserWorkerAdapter({
    workers: () => [worker],
    now: () => now,
    ledger: new InMemoryCommandLedger(),
    transport: () => transport,
    send: async command => { called = true; return workerOutcome(command); },
  });
  assert.equal((await adapter.execute({ ...action, command: "delete_account" })).accepted, false);
  assert.equal((await adapter.execute({ ...action, parameters: { url: "https://docs.example.test/", extra: true } })).accepted, false);
  assert.equal(called, false);
});

test("does not report completion when a worker only acknowledges acceptance", async () => {
  const adapter = new BrowserWorkerAdapter({
    workers: () => [worker],
    now: () => now,
    ledger: new InMemoryCommandLedger(),
    transport: () => transport,
    send: async command => workerOutcome(command, "accepted"),
  });
  const result = await adapter.execute(action);
  assert.equal(result.accepted, false);
  assert.equal(result.reason, "worker_acknowledged_but_not_completed");
});

test("rejects a fabricated or mismatched Core authorization proof before network I/O", async () => {
  let called = false;
  const adapter = new BrowserWorkerAdapter({
    workers: () => [worker],
    now: () => now,
    ledger: new InMemoryCommandLedger(),
    transport: () => transport,
    send: async command => { called = true; return workerOutcome(command); },
  });
  const forged = { ...action, authorizationProof: Object.freeze({}) };
  const result = await adapter.execute(forged);
  assert.equal(result.accepted, false);
  assert.equal(result.reason, "action_not_authorized");
  assert.equal(called, false);
});

test("rejects a valid proof when action identity or digest is changed", async () => {
  const adapter = new BrowserWorkerAdapter({
    workers: () => [worker],
    now: () => now,
    ledger: new InMemoryCommandLedger(),
    transport: () => transport,
    send: async command => workerOutcome(command),
  });
  const changed = { ...action, actionDigest: "sha256:" + "b".repeat(64) };
  const result = await adapter.execute(changed);
  assert.equal(result.accepted, false);
  assert.equal(result.reason, "action_not_authorized");
});
