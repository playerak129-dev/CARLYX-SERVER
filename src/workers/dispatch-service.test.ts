import test from "node:test";
import assert from "node:assert/strict";
import { WorkerDispatchService } from "./dispatch-service.js";
import { issueCoreAuthorizationProof } from "../engine/authorization-capability.js";
import type { RegisteredWorker } from "./registry.js";
import type { WorkerCommand, WorkerResult } from "./protocol.js";
import type { WorkerTransportConfig } from "./transport.js";

const now = Date.parse("2026-12-24T20:00:00.000Z");
const worker: RegisteredWorker = {
  id: "123e4567-e89b-42d3-a456-426614174000",
  kind: "browser", environment: "browser", state: "ready",
  scopes: ["browser.read"], lastSeenAt: new Date(now).toISOString(),
};
const action = {
  missionId: "123e4567-e89b-42d3-a456-426614174001",
  actionId: "123e4567-e89b-42d3-a456-426614174002",
  actionDigest: "sha256:" + "a".repeat(64),
  idempotencyKey: "mission-action-1",
  authorizationProof: issueCoreAuthorizationProof({ missionId: "123e4567-e89b-42d3-a456-426614174001", actionId: "123e4567-e89b-42d3-a456-426614174002", actionDigest: "sha256:" + "a".repeat(64), idempotencyKey: "mission-action-1" }),
  environment: "browser" as const,
  command: "browser.extract_text" as const,
  parameters: { url: "https://docs.example.com/" },
};
const config: WorkerTransportConfig = {
  endpoint: "https://worker.example.com/internal/execute",
  bearerToken: "x".repeat(43),
  allowedHosts: ["worker.example.com"],
};
function result(command: WorkerCommand, status: WorkerResult["status"] = "completed"): WorkerResult {
  return {
    protocolVersion: 1, commandId: command.commandId, workerId: command.workerId,
    actionDigest: command.actionDigest, status,
    startedAt: command.issuedAt, finishedAt: command.issuedAt,
    durationMs: 0,
  };
}
function harness(options: {
  reserveAccepted?: boolean;
  config?: WorkerTransportConfig | null;
  recordResult?: boolean;
  recordAccepted?: boolean;
} = {}) {
  const calls = { reserve: 0, resolve: 0, send: 0, record: 0, accepted: 0 };
  const ledger = {
    async reserve(_command: WorkerCommand) {
      calls.reserve++;
      return options.reserveAccepted === false
        ? { accepted: false as const, reason: "already_reserved" as const }
        : { accepted: true as const, key: "b".repeat(64), payloadDigest: "sha256:" + "c".repeat(64) };
    },
    async recordAccepted(_key: string, _result: WorkerResult) {
      calls.accepted++;
      return options.recordAccepted !== false;
    },
    async recordResult(_key: string, _result: WorkerResult) {
      calls.record++;
      return options.recordResult !== false;
    },
  };
  const service = new WorkerDispatchService({
    listWorkers: async () => [worker],
    ledger,
    resolveTransport: async () => { calls.resolve++; return options.config === undefined ? config : options.config; },
    send: async command => {
      calls.send++;
      return { ok: true as const, result: result(command) };
    },
    now: () => now,
  });
  return { service, calls };
}

test("reserves durably before sending and records a terminal result", async () => {
  const { service, calls } = harness();
  const outcome = await service.dispatch(action);
  assert.equal(outcome.status, "result_recorded");
  assert.deepEqual(calls, { reserve: 1, resolve: 1, send: 1, record: 1, accepted: 0 });
});

test("does not resolve credentials or send when idempotency reservation already exists", async () => {
  const { service, calls } = harness({ reserveAccepted: false });
  const outcome = await service.dispatch(action);
  assert.equal(outcome.status, "already_reserved");
  assert.deepEqual(calls, { reserve: 1, resolve: 0, send: 0, record: 0, accepted: 0 });
});

test("does not send when trusted worker transport configuration is unavailable", async () => {
  const { service, calls } = harness({ config: null });
  const outcome = await service.dispatch(action);
  assert.equal(outcome.status, "worker_configuration_unavailable");
  assert.deepEqual(calls, { reserve: 1, resolve: 1, send: 0, record: 0, accepted: 0 });
});

test("keeps uncertain transport failures reserved for reconciliation without retry", async () => {
  const calls = { reserve: 0, resolve: 0, send: 0, record: 0, accepted: 0 };
  const service = new WorkerDispatchService({
    listWorkers: async () => [worker],
    ledger: {
      async reserve() { calls.reserve++; return { accepted: true as const, key: "b".repeat(64), payloadDigest: "sha256:" + "c".repeat(64) }; },
      async recordAccepted() { calls.accepted++; return true; },
      async recordResult() { calls.record++; return true; },
    },
    resolveTransport: async () => { calls.resolve++; return config; },
    send: async () => { calls.send++; return { ok: false as const, reason: "timeout" as const }; },
    now: () => now,
  });
  const outcome = await service.dispatch(action);
  assert.equal(outcome.status, "transport_failed");
  assert.deepEqual(calls, { reserve: 1, resolve: 1, send: 1, record: 0, accepted: 0 });
});

test("persists accepted acknowledgements without treating them as completion", async () => {
  const { service, calls } = harness();
  const ackService = new WorkerDispatchService({
    listWorkers: async () => [worker],
    ledger: {
      async reserve() { return { accepted: true as const, key: "b".repeat(64), payloadDigest: "d".repeat(71) }; },
      async recordAccepted() { calls.accepted++; return true; },
      async recordResult() { calls.record++; return true; },
    },
    resolveTransport: async () => config,
    send: async command => ({ ok: true as const, result: result(command, "accepted") }),
    now: () => now,
  });
  const outcome = await ackService.dispatch(action);
  assert.equal(outcome.status, "acknowledged");
  assert.equal(calls.accepted, 1);
  assert.equal(calls.record, 0);
});

test("does not claim acknowledgement when its durable state update fails", async () => {
  const { service, calls } = harness({ recordAccepted: false });
  const ackService = new WorkerDispatchService({
    listWorkers: async () => [worker],
    ledger: {
      async reserve() { return { accepted: true as const, key: "b".repeat(64), payloadDigest: "d".repeat(71) }; },
      async recordAccepted() { calls.accepted++; return false; },
      async recordResult() { calls.record++; return true; },
    },
    resolveTransport: async () => config,
    send: async command => ({ ok: true as const, result: result(command, "accepted") }),
    now: () => now,
  });
  const outcome = await ackService.dispatch(action);
  assert.equal(outcome.status, "result_not_recorded");
  assert.equal(calls.accepted, 1);
});

test("does not claim success when durable terminal result recording fails", async () => {
  const { service } = harness({ recordResult: false });
  const outcome = await service.dispatch(action);
  assert.equal(outcome.status, "result_not_recorded");
});
