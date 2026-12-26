import test from "node:test";
import assert from "node:assert/strict";
import { createWorkerTransportConfigResolver } from "./transport-config-resolver.js";
import type { RegisteredWorker } from "./registry.js";

const worker: RegisteredWorker = {
  id: "123e4567-e89b-42d3-a456-426614174102",
  kind: "browser",
  environment: "browser",
  state: "ready",
  scopes: ["browser.read"],
  lastSeenAt: "2026-12-25T12:00:00.000Z",
};
const token = "A".repeat(43);
const endpoint = "https://worker.example.com/internal/execute";
const now = Date.parse(worker.lastSeenAt) + 10_000;

function providers(overrides: {
  endpointProvider?: { resolve: (worker: RegisteredWorker) => Promise<{ endpoint: string; allowedHosts: readonly string[] } | null> };
  secretProvider?: { getBearerToken: (workerId: string) => Promise<string | null> };
} = {}) {
  return {
    endpoints: overrides.endpointProvider ?? {
      async resolve() { return { endpoint, allowedHosts: ["worker.example.com"] }; },
    },
    secrets: overrides.secretProvider ?? { async getBearerToken() { return token; } },
    now: () => now,
  };
}

test("resolves ephemeral transport config from Core endpoint metadata and secret provider", async () => {
  const calls = { endpoint: 0, secret: 0 };
  const resolve = createWorkerTransportConfigResolver({
    ...providers({
      endpointProvider: {
        async resolve(input) {
          calls.endpoint++;
          assert.equal(input.id, worker.id);
          return { endpoint, allowedHosts: ["worker.example.com"] };
        },
      },
      secretProvider: {
        async getBearerToken(workerId) {
          calls.secret++;
          assert.equal(workerId, worker.id);
          return token;
        },
      },
    }),
  });

  const config = await resolve(worker);
  assert.deepEqual(config, {
    endpoint,
    bearerToken: token,
    allowedHosts: ["worker.example.com"],
    timeoutMs: 15_000,
  });
  assert.deepEqual(calls, { endpoint: 1, secret: 1 });
});

test("does not request a secret when worker is not eligible", async () => {
  let secretCalls = 0;
  const resolve = createWorkerTransportConfigResolver({
    ...providers({ secretProvider: { async getBearerToken() { secretCalls++; return token; } } }),
  });

  assert.equal(await resolve({ ...worker, state: "revoked" }), null);
  assert.equal(secretCalls, 0);
  assert.equal(await resolve({ ...worker, environment: "android_device" }), null);
  assert.equal(secretCalls, 0);
});

test("does not request a secret for stale, invalid, or implausibly future heartbeat", async () => {
  let secretCalls = 0;
  const resolve = createWorkerTransportConfigResolver({
    ...providers({ secretProvider: { async getBearerToken() { secretCalls++; return token; } } }),
  });

  assert.equal(await resolve({ ...worker, lastSeenAt: new Date(now - 90_001).toISOString() }), null);
  assert.equal(await resolve({ ...worker, lastSeenAt: "not-a-date" }), null);
  assert.equal(await resolve({ ...worker, lastSeenAt: new Date(now + 30_001).toISOString() }), null);
  assert.equal(secretCalls, 0);
});

test("fails closed when Core endpoint metadata is missing or mismatched", async () => {
  let secretCalls = 0;
  const resolve = createWorkerTransportConfigResolver({
    ...providers({
      endpointProvider: {
        async resolve() {
          return { endpoint: "https://attacker.example.net/internal/execute", allowedHosts: ["worker.example.com"] };
        },
      },
      secretProvider: { async getBearerToken() { secretCalls++; return token; } },
    }),
  });

  assert.equal(await resolve(worker), null);
  assert.equal(secretCalls, 0);
});

test("rejects endpoint paths, credentials, query strings and non-HTTPS schemes", async () => {
  const unsafe = [
    "http://worker.example.com/internal/execute",
    "https://user:pass@worker.example.com/internal/execute",
    "https://worker.example.com/other",
    "https://worker.example.com/internal/execute?next=https://attacker.example",
  ];
  for (const value of unsafe) {
    const resolve = createWorkerTransportConfigResolver({
      ...providers({
        endpointProvider: { async resolve() { return { endpoint: value, allowedHosts: ["worker.example.com"] }; } },
      }),
    });
    assert.equal(await resolve(worker), null, value);
  }
});

test("rejects malformed or missing credentials without exposing them", async () => {
  for (const invalid of [null, "", "short", "A".repeat(42), "A".repeat(44), "A".repeat(42) + "!"]) {
    const resolve = createWorkerTransportConfigResolver({
      ...providers({ secretProvider: { async getBearerToken() { return invalid; } } }),
    });
    assert.equal(await resolve(worker), null);
  }
});

test("fails closed when either trusted provider throws", async () => {
  const endpointFailure = createWorkerTransportConfigResolver({
    ...providers({ endpointProvider: { async resolve() { throw new Error("private endpoint provider detail"); } } }),
  });
  assert.equal(await endpointFailure(worker), null);

  const secretFailure = createWorkerTransportConfigResolver({
    ...providers({ secretProvider: { async getBearerToken() { throw new Error("private secret provider detail"); } } }),
  });
  assert.equal(await secretFailure(worker), null);
});

test("rejects unsafe resolver timeout and heartbeat bounds", () => {
  assert.throws(() => createWorkerTransportConfigResolver({
    ...providers(),
    timeoutMs: 100,
  }), /worker_transport_timeout_invalid/);
  assert.throws(() => createWorkerTransportConfigResolver({
    ...providers(),
    maxHeartbeatAgeMs: 500_000,
  }), /worker_heartbeat_age_invalid/);
});
