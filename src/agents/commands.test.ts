import test from "node:test";
import assert from "node:assert/strict";
import type { Pool } from "pg";
import { AgentService } from "./service.js";

function commandPool(command: Record<string, unknown> | null = null) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const client = {
    async query(sql: string, params: unknown[] = []) {
      calls.push({ sql, params });
      if (sql.includes("SELECT id, command_type, payload, expires_at")) {
        return { rows: command ? [command] : [], rowCount: command ? 1 : 0 };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {},
  };
  const pool = {
    async connect() { return client; },
    async query(sql: string, params: unknown[] = []) {
      calls.push({ sql, params });
      return { rows: [], rowCount: 1 };
    },
  } as unknown as Pool;
  return { pool, calls };
}

test("claimNextCommand claims and returns the next allowlisted diagnostic", async () => {
  const { pool, calls } = commandPool({
    id: "command-1",
    command_type: "device_diagnostics",
    payload: {},
    expires_at: new Date(Date.now() + 60_000),
  });
  const service = new AgentService(pool);

  const command = await service.claimNextCommand("device-1");

  assert.equal(command?.id, "command-1");
  assert.equal(command?.type, "device_diagnostics");
  assert.deepEqual(command?.payload, {});
  assert.ok(command?.expiresAt);
  assert.ok(calls.some(call => call.sql === "BEGIN"));
  assert.ok(calls.some(call => call.sql.includes("FOR UPDATE SKIP LOCKED")));
  assert.ok(calls.some(call => call.sql.includes("SET status = 'queued', claimed_at = NULL") && call.sql.includes("INTERVAL '60 seconds'")));
  assert.ok(calls.some(call => call.sql.includes("SET status = 'claimed'")));
  assert.ok(calls.some(call => call.sql === "COMMIT"));
});

test("claimNextCommand commits cleanly when the queue is empty", async () => {
  const { pool, calls } = commandPool(null);
  const service = new AgentService(pool);

  assert.equal(await service.claimNextCommand("device-1"), null);
  assert.ok(calls.some(call => call.sql === "COMMIT"));
  assert.ok(!calls.some(call => call.sql.includes("SET status = 'claimed'")));
});

test("completeCommand binds the result to its device and accepts one claimed command", async () => {
  const { pool, calls } = commandPool();
  const service = new AgentService(pool);

  const accepted = await service.completeCommand(
    "device-1",
    "command-1",
    "succeeded",
    { batteryPercent: 82, executionMode: "read_only_diagnostics" },
  );

  assert.equal(accepted, true);
  const update = calls.find(call => call.sql.includes("UPDATE agent_commands"));
  assert.ok(update);
  assert.deepEqual(update.params.slice(0, 3), ["command-1", "device-1", "succeeded"]);
  assert.ok(update.sql.includes("status = 'claimed'"));
  assert.ok(update.sql.includes("revoked_at IS NULL"));
});

test("completeCommand rejects oversized result payloads before writing", async () => {
  const { pool, calls } = commandPool();
  const service = new AgentService(pool);

  await assert.rejects(
    service.completeCommand("device-1", "command-1", "succeeded", { detail: "x".repeat(8_100) }),
    /exceeds 8 KB/,
  );
  assert.equal(calls.length, 0);
});
