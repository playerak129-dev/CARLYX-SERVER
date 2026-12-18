import test from "node:test";
import assert from "node:assert/strict";
import type { Pool } from "pg";
import { AgentService } from "./service.js";

function fakePool() {
  const stored: { challengeDigest?: unknown; deviceDigest?: unknown; revoked?: boolean; challengeAvailable: boolean } = {
    challengeAvailable: true,
  };
  const client = {
    async query(sql: string, params: unknown[] = []) {
      if (sql.includes("UPDATE agent_pairing_challenges")) {
        if (!stored.challengeAvailable) return { rows: [], rowCount: 0 };
        stored.challengeAvailable = false;
        return { rows: [{ id: "challenge-id", device_label: "Test Android" }], rowCount: 1 };
      }
      if (sql.includes("INSERT INTO agent_devices")) {
        stored.deviceDigest = params[4];
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    release() {},
  };
  const pool = {
    async query(sql: string, params: unknown[] = []) {
      if (sql.includes("INSERT INTO agent_pairing_challenges")) {
        stored.challengeDigest = params[1];
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes("SELECT id, scopes FROM agent_devices")) {
        return stored.revoked
          ? { rows: [], rowCount: 0 }
          : { rows: stored.deviceDigest === params[0] ? [{ id: "device-id", scopes: ["heartbeat:write"] }] : [], rowCount: stored.deviceDigest === params[0] ? 1 : 0 };
      }
      if (sql.includes("UPDATE agent_devices SET revoked_at")) {
        stored.revoked = true;
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    async connect() { return client; },
  } as unknown as Pool;
  return { pool, stored };
}

test("pairing challenge stores only a digest and returns a high-entropy one-time code", async () => {
  const { pool, stored } = fakePool();
  const service = new AgentService(pool);
  const challenge = await service.createPairingChallenge("Test Android");
  assert.equal(challenge.code.length, 43);
  assert.equal(typeof stored.challengeDigest, "string");
  assert.match(stored.challengeDigest as string, /^[a-f0-9]{64}$/);
  assert.notEqual(stored.challengeDigest, challenge.code);
  assert.ok(Date.parse(challenge.expiresAt) > Date.now());
});

test("pairing issues a device token whose stored representation is a digest", async () => {
  const { pool, stored } = fakePool();
  const service = new AgentService(pool);
  const paired = await service.pair({
    code: "A".repeat(43), platform: "android", osVersion: "13", agentVersion: "0.1.0",
  });
  assert.ok(paired);
  assert.equal(paired.deviceToken.length, 43);
  assert.match(stored.deviceDigest as string, /^[a-f0-9]{64}$/);
  assert.notEqual(stored.deviceDigest, paired.deviceToken);
});

test("pairing rejects a replayed or expired challenge", async () => {
  const { pool, stored } = fakePool();
  stored.challengeAvailable = false;
  const service = new AgentService(pool);
  const paired = await service.pair({
    code: "B".repeat(43), platform: "android", osVersion: "13", agentVersion: "0.1.0",
  });
  assert.equal(paired, null);
});

test("invalid metadata is rejected before a database connection is opened", async () => {
  const { pool } = fakePool();
  const service = new AgentService(pool);
  await assert.rejects(
    service.pair({ code: "C".repeat(43), platform: "android", osVersion: "", agentVersion: "0.1.0" }),
    /osVersion must be a non-empty string/,
  );
});

test("pairing rejects non-canonical pairing codes before opening a database connection", async () => {
  let connections = 0;
  const pool = {
    async query() { return { rows: [], rowCount: 0 }; },
    async connect() { connections += 1; throw new Error("unexpected connection"); },
  } as unknown as Pool;
  const service = new AgentService(pool);
  const paired = await service.pair({
    code: "not-a-generated-code", platform: "android", osVersion: "13", agentVersion: "0.1.0",
  });
  assert.equal(paired, null);
  assert.equal(connections, 0);
});

test("authentication rejects non-canonical device tokens before querying storage", async () => {
  let queries = 0;
  const pool = {
    async query() { queries += 1; return { rows: [], rowCount: 0 }; },
  } as unknown as Pool;
  const service = new AgentService(pool);
  assert.equal(await service.authenticate("short-token"), null);
  assert.equal(queries, 0);
});
