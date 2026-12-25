import test from "node:test";
import assert from "node:assert/strict";
import { BrowserWorkerAdapter } from "./adapter.js";
import { InMemoryCommandLedger } from "../../workers/ledger.js";
import { issueCoreAuthorizationProof } from "../../engine/authorization-capability.js";
import type { RegisteredWorker } from "../../workers/registry.js";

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

test("bridges an authorized navigation action to browser.extract_text and returns evidence", async () => {
  let sent: unknown;
  const adapter = new BrowserWorkerAdapter({
    workers: () => [worker],
    now: () => now,
    ledger: new InMemoryCommandLedger(),
    transport: () => ({
      endpoint: "https://worker.example.test/internal/execute",
      bearerToken: "x".repeat(40),
      allowedHosts: ["worker.example.test"],
      fetchImpl: async (_input, init) => {
        sent = JSON.parse(String(init?.body));
        const command = sent as { commandId: string; workerId: string; actionDigest: string };
        return new Response(JSON.stringify({
          protocolVersion: 1,
          commandId: command.commandId,
          workerId: command.workerId,
          actionDigest: command.actionDigest,
          status: "completed",
          startedAt: "2026-12-21T05:00:01.000Z",
          finishedAt: "2026-12-21T05:00:02.000Z",
          durationMs: 1000,
          evidence: { kind: "text", value: "CARLYX test page" },
        }), { status: 200, headers: { "content-type": "application/json" } });
      },
    }),
  });
  const result = await adapter.execute(action);
  assert.equal(result.accepted, true);
  assert.deepEqual(result.evidence, { kind: "text", value: "CARLYX test page" });
  assert.equal((sent as { command: string }).command, "browser.extract_text");
  assert.equal((sent as { requiredScopes: string[] }).requiredScopes[0], "browser.read");
});

test("does not dispatch unsupported commands or malformed navigation parameters", async () => {
  const adapter = new BrowserWorkerAdapter({
    workers: () => [worker],
    now: () => now,
    ledger: new InMemoryCommandLedger(),
    transport: () => ({
      endpoint: "https://worker.example.test/internal/execute",
      bearerToken: "x".repeat(40),
      allowedHosts: ["worker.example.test"],
      fetchImpl: async () => { throw new Error("network_must_not_be_called"); },
    }),
  });
  assert.equal((await adapter.execute({ ...action, command: "delete_account" })).accepted, false);
  assert.equal((await adapter.execute({ ...action, parameters: { url: "https://docs.example.test/", extra: true } })).accepted, false);
});

test("does not report completion when a worker only acknowledges acceptance", async () => {
  const adapter = new BrowserWorkerAdapter({
    workers: () => [worker],
    now: () => now,
    ledger: new InMemoryCommandLedger(),
    transport: () => ({
      endpoint: "https://worker.example.test/internal/execute",
      bearerToken: "x".repeat(40),
      allowedHosts: ["worker.example.test"],
      fetchImpl: async (_input, init) => {
        const command = JSON.parse(String(init?.body)) as { commandId: string; workerId: string; actionDigest: string };
        return new Response(JSON.stringify({
          protocolVersion: 1, commandId: command.commandId, workerId: command.workerId,
          actionDigest: command.actionDigest, status: "accepted",
          startedAt: "2026-12-21T05:00:01.000Z", finishedAt: "2026-12-21T05:00:01.000Z",
          durationMs: 0,
        }), { status: 200 });
      },
    }),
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
    transport: () => ({
      endpoint: "https://worker.example.test/internal/execute",
      bearerToken: "x".repeat(40),
      allowedHosts: ["worker.example.test"],
      fetchImpl: async () => { called = true; throw new Error("network_must_not_be_called"); },
    }),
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
    transport: () => ({
      endpoint: "https://worker.example.test/internal/execute",
      bearerToken: "x".repeat(40),
      allowedHosts: ["worker.example.test"],
      fetchImpl: async () => { throw new Error("network_must_not_be_called"); },
    }),
  });
  const changed = { ...action, actionDigest: "sha256:" + "b".repeat(64) };
  const result = await adapter.execute(changed);
  assert.equal(result.accepted, false);
  assert.equal(result.reason, "action_not_authorized");
});
