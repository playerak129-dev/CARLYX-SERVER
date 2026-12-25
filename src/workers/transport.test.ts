import test from "node:test";
import assert from "node:assert/strict";
import { sendWorkerCommand } from "./transport.js";
import { InMemoryCommandLedger } from "./ledger.js";
import type { WorkerCommand, WorkerResult } from "./protocol.js";

const command: WorkerCommand = {
  protocolVersion: 1,
  commandId: "123e4567-e89b-42d3-a456-426614174000",
  workerId: "123e4567-e89b-42d3-a456-426614174001",
  missionId: "123e4567-e89b-42d3-a456-426614174002",
  actionId: "123e4567-e89b-42d3-a456-426614174003",
  actionDigest: "sha256:" + "a".repeat(64),
  idempotencyKey: "mission-step-1",
  command: "browser.extract_text",
  parameters: { url: "https://docs.example.test/" },
  issuedAt: "2026-12-18T20:00:00.000Z",
  expiresAt: "2026-12-18T20:01:00.000Z",
  requiredScopes: ["browser.read"],
};
const result: WorkerResult = {
  protocolVersion: 1, commandId: command.commandId, workerId: command.workerId,
  actionDigest: command.actionDigest, status: "completed",
  startedAt: "2026-12-18T20:00:01.000Z", finishedAt: "2026-12-18T20:00:02.000Z",
  durationMs: 1000, evidence: { kind: "text", value: "page text" },
};
const config = { endpoint: "https://worker.example.test/internal/execute", bearerToken: "x".repeat(40), allowedHosts: ["worker.example.test"] };

test("sends a command and validates the worker result envelope", async () => {
  const outcome = await sendWorkerCommand(command, {
    ...config,
    fetchImpl: async (_input, init) => {
      assert.equal(init?.method, "POST");
      assert.equal(init?.redirect, "manual");
      return new Response(JSON.stringify(result), { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  assert.equal(outcome.ok, true);
  if (outcome.ok) assert.equal(outcome.result.status, "completed");
});

test("rejects non-HTTPS and unsafe endpoint URLs before network access", async () => {
  let called = false;
  const outcome = await sendWorkerCommand(command, {
    ...config, endpoint: "http://127.0.0.1/internal/execute",
    fetchImpl: async () => { called = true; return new Response("{}"); },
  });
  assert.deepEqual(outcome, { ok: false, reason: "invalid_configuration" });
  assert.equal(called, false);
});

test("blocks redirects and mismatched result identity", async () => {
  const redirect = await sendWorkerCommand(command, { ...config, fetchImpl: async () => new Response("", { status: 302 }) });
  assert.deepEqual(redirect, { ok: false, reason: "redirect_blocked" });
  const wrong = await sendWorkerCommand(command, {
    ...config,
    fetchImpl: async () => new Response(JSON.stringify({ ...result, commandId: "123e4567-e89b-42d3-a456-426614174099" }), { status: 200 }),
  });
  assert.deepEqual(wrong, { ok: false, reason: "invalid_response" });
});

test("ledger reserves an idempotency key once and detects payload conflicts", async () => {
  const ledger = new InMemoryCommandLedger();
  const first = await ledger.reserve(command);
  assert.equal(first.accepted, true);
  assert.deepEqual(await ledger.reserve(command), { accepted: false, reason: "already_reserved" });
  const retry = { ...command, commandId: "123e4567-e89b-42d3-a456-426614174099", issuedAt: "2026-12-18T20:00:10.000Z", expiresAt: "2026-12-18T20:01:10.000Z" };
  assert.deepEqual(await ledger.reserve(retry), { accepted: false, reason: "already_reserved" });
  const altered = { ...command, parameters: { url: "https://docs.example.test/other" } };
  assert.deepEqual(await ledger.reserve(altered), { accepted: false, reason: "idempotency_conflict" });
});

test("ledger records a result only once for an acquired reservation", async () => {
  const ledger = new InMemoryCommandLedger();
  const reservation = await ledger.reserve(command);
  assert.equal(reservation.accepted, true);
  if (!reservation.accepted) return;
  assert.equal(await ledger.recordResult(reservation.key, result), true);
  assert.equal(await ledger.recordResult(reservation.key, result), false);
});


test("rejects oversized streamed bodies before buffering the full response", async () => {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(5_000));
      controller.enqueue(new Uint8Array(5_000));
      controller.close();
    },
  });
  const outcome = await sendWorkerCommand(command, {
    ...config,
    fetchImpl: async () => new Response(body, { status: 200 }),
  });
  assert.deepEqual(outcome, { ok: false, reason: "response_too_large" });
});

test("rejects malformed content-length and invalid UTF-8 responses", async () => {
  const malformedLength = await sendWorkerCommand(command, {
    ...config,
    fetchImpl: async () => new Response(JSON.stringify(result), {
      status: 200, headers: { "content-length": "not-a-number" },
    }),
  });
  assert.deepEqual(malformedLength, { ok: false, reason: "invalid_response" });
  const invalidUtf8 = new Response(new Uint8Array([0xc3, 0x28]), { status: 200 });
  const invalidEncoding = await sendWorkerCommand(command, {
    ...config, fetchImpl: async () => invalidUtf8,
  });
  assert.deepEqual(invalidEncoding, { ok: false, reason: "invalid_response" });
});


test("rejects endpoints outside the Core-provisioned host allowlist", async () => {
  let called = false;
  const outcome = await sendWorkerCommand(command, {
    ...config,
    endpoint: "https://attacker.example.test/internal/execute",
    fetchImpl: async () => { called = true; return new Response(JSON.stringify(result)); },
  });
  assert.deepEqual(outcome, { ok: false, reason: "invalid_configuration" });
  assert.equal(called, false);
});

test("does not accept an arbitrary worker endpoint without an allowlist", async () => {
  const { allowedHosts: _ignored, ...unsafeConfig } = config;
  const outcome = await sendWorkerCommand(command, {
    ...unsafeConfig,
    fetchImpl: async () => new Response(JSON.stringify(result)),
  } as unknown as typeof config);
  assert.deepEqual(outcome, { ok: false, reason: "invalid_configuration" });
});


test("rejects IP literals and local-network hostnames even when explicitly allowlisted", async () => {
  for (const host of ["127.0.0.1", "[::1]", "localhost", "printer.local", "metadata.internal"]) {
    let called = false;
    const outcome = await sendWorkerCommand(command, {
      endpoint: `https://${host}/internal/execute`,
      bearerToken: "x".repeat(40),
      allowedHosts: [host],
      fetchImpl: async () => { called = true; return new Response(JSON.stringify(result)); },
    });
    assert.deepEqual(outcome, { ok: false, reason: "invalid_configuration" }, host);
    assert.equal(called, false, host);
  }
});

test("normalizes a trailing DNS dot but still requires an exact allowlisted hostname", async () => {
  const outcome = await sendWorkerCommand(command, {
    endpoint: "https://worker.example.test./internal/execute",
    bearerToken: "x".repeat(40),
    allowedHosts: ["worker.example.test"],
    fetchImpl: async () => new Response(JSON.stringify(result)),
  });
  assert.equal(outcome.ok, true);
});
