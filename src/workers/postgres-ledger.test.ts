import test from "node:test";
import assert from "node:assert/strict";
import type { Pool } from "pg";
import { PostgresCommandLedger } from "./postgres-ledger.js";

const now = Date.parse("2026-12-18T14:00:00.000Z");

test("loads pending PostgreSQL rows and evaluates recovery without mutation", async () => {
  let receivedSql = "";
  let receivedValues: unknown[] = [];
  const fakePool = {
    query: async (sql: string, values: unknown[]) => {
      receivedSql = sql;
      receivedValues = values;
      return {
        rows: [
          {
            ledger_key: "a".repeat(64),
            command_id: "11111111-1111-4111-8111-111111111111",
            worker_id: "22222222-2222-4222-8222-222222222222",
            mission_id: "33333333-3333-4333-8333-333333333333",
            action_digest: "sha256:" + "b".repeat(64),
            status: "reserved",
            created_at: new Date(now - 10_000),
            completed_at: null,
            has_result: false,
          },
          {
            ledger_key: "c".repeat(64),
            command_id: "44444444-4444-4444-8444-444444444444",
            worker_id: "55555555-5555-4555-8555-555555555555",
            mission_id: "66666666-6666-4666-8666-666666666666",
            action_digest: "sha256:" + "d".repeat(64),
            status: "accepted",
            created_at: new Date(now - 10_000),
            completed_at: null,
            has_result: false,
          },
        ],
      };
    },
  } as unknown as Pool;
  const ledger = new PostgresCommandLedger(fakePool);

  const candidates = await ledger.loadRecoveryCandidates(25, now);

  assert.equal(candidates.length, 2);
  assert.deepEqual(candidates.map((item) => item.decision), [
    { decision: "wait", reason: "within_lease" },
    { decision: "reconcile", reason: "accepted_without_result" },
  ]);
  assert.match(receivedSql, /WHERE status IN \('reserved', 'accepted'\)/);
  assert.deepEqual(receivedValues, [25]);
});

test("rejects an unsafe recovery scan limit before querying", async () => {
  let queried = false;
  const fakePool = {
    query: async () => {
      queried = true;
      return { rows: [] };
    },
  } as unknown as Pool;
  const ledger = new PostgresCommandLedger(fakePool);

  await assert.rejects(() => ledger.loadRecoveryCandidates(201, now), {
    name: "RangeError",
    message: "recovery_limit_out_of_range",
  });
  assert.equal(queried, false);
});
