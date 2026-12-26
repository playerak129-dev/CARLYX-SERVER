import test from "node:test";
import assert from "node:assert/strict";
import { sendWorkerCommandWithDependencies } from "./transport.js";
import { InMemoryCommandLedger } from "./ledger.js";
import type { WorkerCommand, WorkerResult } from "./protocol.js";
import { lookup } from "node:dns/promises";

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
const publicResolver = (async () => [{ address: "1.1.1.1", family: 4 }]) as unknown as typeof lookup;

function mockRequest(statusCode = 200, body: Uint8Array = Buffer.from(JSON.stringify(result))) {
  return async (_url: URL, options: import("node:https").RequestOptions, payload: string) => {
    assert.equal(options.method, "POST");
    assert.equal(options.rejectUnauthorized, true);
    assert.equal(payload, JSON.stringify(command));
    assert.equal(typeof options.lookup, "function");
    return { statusCode, headers: { "content-length": String(body.byteLength) }, body };
  };
}

test("pins the first validated DNS answer and never performs a second resolution", async () => {
  let resolvedHost = "";
  let resolutionCalls = 0;
  // A second lookup would return a private address, simulating DNS rebinding.
  const rebindingResolver = (async () => {
    resolutionCalls += 1;
    return resolutionCalls === 1
      ? [{ address: "1.1.1.1", family: 4 }]
      : [{ address: "127.0.0.1", family: 4 }];
  }) as unknown as typeof lookup;
  const request = async (url: URL, options: import("node:https").RequestOptions, payload: string) => {
    assert.equal(url.hostname, "worker.example.test");
    assert.equal(options.method, "POST");
    assert.equal(options.rejectUnauthorized, true);
    assert.equal(payload, JSON.stringify(command));
    const lookupFn = options.lookup;
    assert.equal(typeof lookupFn, "function");
    await new Promise<void>((resolve, reject) => {
      lookupFn!("worker.example.test", {}, (error, address, family) => {
        if (error) return reject(error);
        resolvedHost = typeof address === "string" ? address : address[0]?.address ?? "";
        assert.equal(family, 4);
        resolve();
      });
    });
    return { statusCode: 200, headers: { "content-length": String(Buffer.byteLength(JSON.stringify(result))) }, body: Buffer.from(JSON.stringify(result)) };
  };
  const outcome = await sendWorkerCommandWithDependencies(command, config, { request, resolver: rebindingResolver });
  assert.equal(resolvedHost, "1.1.1.1");
  assert.equal(resolutionCalls, 1);
  assert.equal(outcome.ok, true);
  if (outcome.ok) assert.equal(outcome.result.status, "completed");
});

test("rejects mixed public/private DNS answers before opening the request", async () => {
  let requestCalled = false;
  const resolver = (async () => [
    { address: "1.1.1.1", family: 4 },
    { address: "10.0.0.8", family: 4 },
  ]) as unknown as typeof lookup;
  const request = async (_url: URL, options: import("node:https").RequestOptions) => {
    await new Promise<void>((_resolve, reject) => options.lookup!("worker.example.test", {}, error => {
      assert.ok(error);
      reject(error);
    }));
    requestCalled = true;
    throw new Error("must_not_connect");
  };
  const outcome = await sendWorkerCommandWithDependencies(command, config, { request, resolver });
  assert.deepEqual(outcome, { ok: false, reason: "invalid_configuration" });
  assert.equal(requestCalled, false);
});

test("blocks redirects and non-success HTTP responses", async () => {
  const redirect = await sendWorkerCommandWithDependencies(command, config, { request: mockRequest(302), resolver: publicResolver });
  assert.deepEqual(redirect, { ok: false, reason: "redirect_blocked" });
  const failed = await sendWorkerCommandWithDependencies(command, config, { request: mockRequest(503), resolver: publicResolver });
  assert.deepEqual(failed, { ok: false, reason: "http_error" });
});

test("rejects mismatched worker result identity and invalid UTF-8", async () => {
  const wrongBody = Buffer.from(JSON.stringify({ ...result, commandId: "123e4567-e89b-42d3-a456-426614174099" }));
  const wrong = await sendWorkerCommandWithDependencies(command, config, { request: mockRequest(200, wrongBody), resolver: publicResolver });
  assert.deepEqual(wrong, { ok: false, reason: "invalid_response" });
  const invalid = await sendWorkerCommandWithDependencies(command, config, { request: mockRequest(200, new Uint8Array([0xc3, 0x28])), resolver: publicResolver });
  assert.deepEqual(invalid, { ok: false, reason: "invalid_response" });
});

test("rejects oversized response bodies", async () => {
  const tooLarge = await sendWorkerCommandWithDependencies(command, config, { request: mockRequest(200, new Uint8Array(8_193)), resolver: publicResolver });
  assert.deepEqual(tooLarge, { ok: false, reason: "response_too_large" });
});

test("rejects unsafe endpoint URLs before DNS or network access", async () => {
  let resolverCalled = false;
  let requestCalled = false;
  const resolver = (async () => { resolverCalled = true; return [{ address: "1.1.1.1", family: 4 }]; }) as unknown as typeof lookup;
  const outcome = await sendWorkerCommandWithDependencies(command, {
    ...config, endpoint: "http://127.0.0.1/internal/execute",
  }, {
    resolver,
    request: async () => { requestCalled = true; throw new Error("must_not_connect"); },
  });
  assert.deepEqual(outcome, { ok: false, reason: "invalid_configuration" });
  assert.equal(resolverCalled, false);
  assert.equal(requestCalled, false);
});

test("rejects endpoint hosts outside the exact Core allowlist", async () => {
  let requestCalled = false;
  const outcome = await sendWorkerCommandWithDependencies(command, {
    ...config, endpoint: "https://attacker.example.test/internal/execute",
  }, {
    resolver: publicResolver,
    request: async () => { requestCalled = true; throw new Error("must_not_connect"); },
  });
  assert.deepEqual(outcome, { ok: false, reason: "invalid_configuration" });
  assert.equal(requestCalled, false);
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
