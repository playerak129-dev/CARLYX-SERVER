import test from "node:test";
import assert from "node:assert/strict";
import { lookup as dnsLookup } from "node:dns/promises";
import type { LookupFunction } from "node:net";
import { AdapterRegistry } from "../adapters/registry.js";
import { BrowserWorkerAdapter } from "../adapters/browser/adapter.js";
import { InMemoryCommandLedger } from "../workers/ledger.js";
import { sendWorkerCommandWithDependencies } from "../workers/transport.js";
import type { WorkerCommand, WorkerResult } from "../workers/protocol.js";
import type { WorkerTransportConfig } from "../workers/transport.js";
import type { RegisteredWorker } from "../workers/registry.js";
import type { CheckpointStore, ExecutionCheckpoint, MissionPlan } from "./contracts.js";
import { MissionRunner } from "./runner.js";
import { sealAction } from "./digest.js";

const now = Date.parse("2026-12-25T12:00:00.000Z");
const missionId = "123e4567-e89b-42d3-a456-426614174100";
const actionId = "123e4567-e89b-42d3-a456-426614174101";
const workerId = "123e4567-e89b-42d3-a456-426614174102";

const worker: RegisteredWorker = {
  id: workerId,
  kind: "browser",
  environment: "browser",
  state: "ready",
  scopes: ["browser.read"],
  lastSeenAt: new Date(now).toISOString(),
};

const transport: WorkerTransportConfig = {
  endpoint: "https://worker.example.test/internal/execute",
  bearerToken: "t".repeat(43),
  allowedHosts: ["worker.example.test"],
};

const resolver = (async () => [
  { address: "1.1.1.1", family: 4 },
]) as unknown as typeof dnsLookup;

function createHarness(approved: boolean, verifierAccepts = true) {
  const checkpoints = new Map<string, ExecutionCheckpoint>();
  const checkpointStore: CheckpointStore = {
    async save(checkpoint) {
      checkpoints.set(checkpoint.actionId, checkpoint);
    },
    async get(_mission, action) {
      return checkpoints.get(action) ?? null;
    },
    async claimRunning(_mission, action, attempts) {
      const prior = checkpoints.get(action);
      if (prior && !["pending", "failed", "awaiting_approval"].includes(prior.status)) return false;
      checkpoints.set(action, {
        missionId,
        actionId: action,
        status: "running",
        attempts,
        updatedAt: new Date(now).toISOString(),
      });
      return true;
    },
  };

  const dispatch = { count: 0 };
  const adapter = new BrowserWorkerAdapter({
    workers: () => [worker],
    transport: () => transport,
    ledger: new InMemoryCommandLedger(),
    now: () => now,
    send: async (command: WorkerCommand, config: WorkerTransportConfig) => {
      dispatch.count += 1;
      return sendWorkerCommandWithDependencies(command, config, {
        resolver,
        request: async (_url, options, body) => {
          assert.equal(options.method, "POST");
          assert.equal(options.rejectUnauthorized, true);
          assert.equal(body, JSON.stringify(command));
          const lookupFn = options.lookup as LookupFunction;
          await new Promise<void>((resolve, reject) => {
            lookupFn("worker.example.test", {}, (error, address, family) => {
              if (error) return reject(error);
              assert.equal(address, "1.1.1.1");
              assert.equal(family, 4);
              resolve();
            });
          });
          const result: WorkerResult = {
            protocolVersion: 1,
            commandId: command.commandId,
            workerId: command.workerId,
            actionDigest: command.actionDigest,
            status: "completed",
            startedAt: "2026-12-25T12:00:01.000Z",
            finishedAt: "2026-12-25T12:00:02.000Z",
            durationMs: 1000,
            evidence: { kind: "text", value: "CARLYX E2E verified page content" },
          };
          const responseBody = Buffer.from(JSON.stringify(result));
          return {
            statusCode: 200,
            headers: { "content-length": String(responseBody.byteLength) },
            body: responseBody,
          };
        },
      });
    },
  });

  const adapters = new AdapterRegistry();
  adapters.register(adapter);
  const runner = new MissionRunner(
    adapters,
    checkpointStore,
    {
      async consume() {
        return approved ? { approved: true, approvalId: "approval-e2e-1" } : { approved: false };
      },
    },
    {
      async verify(input) {
        const valid = verifierAccepts && input.accepted &&
          input.workerEvidence?.kind === "text" &&
          input.workerEvidence.value.includes("CARLYX E2E");
        return valid
          ? { verified: true, evidence: "independent-test-verifier:passed" }
          : { verified: false, reason: "evidence_verification_failed" };
      },
    },
  );

  const action = sealAction(missionId, {
    id: actionId,
    title: "Navigate to documentation",
    risk: "reversible",
    command: "navigate",
    parameters: { url: "https://docs.example.test/" },
    idempotencyKey: "e2e-navigation-001",
  });
  const plan: MissionPlan = {
    missionId,
    summary: "Exercise the authorized browser execution path",
    steps: [action],
    createdAt: new Date(now).toISOString(),
  };

  return { runner, plan, checkpoints, dispatch };
}

test("end-to-end: approved mission is authorized, DNS-pinned, dispatched once, and verified", async () => {
  const harness = createHarness(true);
  const result = await harness.runner.run(harness.plan, "browser-worker");

  assert.deepEqual(result.completed, [actionId]);
  assert.deepEqual(result.blocked, []);
  assert.deepEqual(result.failed, []);
  assert.equal(harness.dispatch.count, 1);
  assert.equal(harness.checkpoints.get(actionId)?.status, "succeeded");
  assert.equal(
    harness.checkpoints.get(actionId)?.evidence,
    "independent-test-verifier:passed",
  );
});


test("end-to-end: completed worker response is not success when evidence verification rejects it", async () => {
  const harness = createHarness(true, false);
  const result = await harness.runner.run(harness.plan, "browser-worker");

  assert.deepEqual(result.completed, []);
  assert.deepEqual(result.blocked, []);
  assert.equal(result.failed.length, 1);
  assert.equal(result.failed[0]?.reason, "evidence_verification_failed");
  assert.equal(harness.dispatch.count, 1);
  assert.equal(harness.checkpoints.get(actionId)?.status, "failed");
  assert.notEqual(
    harness.checkpoints.get(actionId)?.evidence,
    "independent-test-verifier:passed",
  );
});

test("end-to-end: missing approval blocks the mission before any worker dispatch", async () => {
  const harness = createHarness(false);
  const result = await harness.runner.run(harness.plan, "browser-worker");

  assert.deepEqual(result.completed, []);
  assert.equal(result.blocked.length, 1);
  assert.equal(result.failed.length, 0);
  assert.equal(harness.dispatch.count, 0);
  assert.equal(harness.checkpoints.get(actionId)?.status, "awaiting_approval");
});
