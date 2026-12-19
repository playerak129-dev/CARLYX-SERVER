import test from "node:test";
import assert from "node:assert/strict";
import type { Pool } from "pg";
import { PostgresOperatorAuditStore } from "./postgres-operator-audit.js";
import type { OperatorDecisionInput } from "./operator-reconciliation.js";

const now = Date.parse("2026-12-18T20:00:00.000Z");
const row = {
  ledger_key: "a".repeat(64),
  command_id: "123e4567-e89b-42d3-a456-426614174000",
  worker_id: "123e4567-e89b-42d3-a456-426614174001",
  mission_id: "123e4567-e89b-42d3-a456-426614174002",
  action_digest: "sha256:" + "b".repeat(64),
  status: "reserved" as const, created_at: new Date(now - 120_000),
  completed_at: null, has_result: false,
};
const input: OperatorDecisionInput = {
  decisionId: "123e4567-e89b-42d3-a456-426614174003",
  ledgerKey: row.ledger_key, commandId: row.command_id, workerId: row.worker_id,
  missionId: row.mission_id, actionDigest: row.action_digest,
  actorId: "123e4567-e89b-42d3-a456-426614174004",
  resolution: "confirm_not_executed", evidenceDigests: ["sha256:" + "c".repeat(64)],
  rationale: "Worker logs and independent state confirm no execution.",
  decidedAt: new Date(now).toISOString(),
};
function makePool(options: { ledgerRows?: typeof row[]; failEvidence?: boolean } = {}) {
  const calls: Array<{ sql: string; values?: unknown[] }> = [];
  let released = false;
  const client = {
    query: async (sql: string, values?: unknown[]) => {
      calls.push({ sql, values });
      if (sql.includes("FROM carlyx_worker_command_ledger")) {
        const rows = options.ledgerRows ?? [row];
        return { rows, rowCount: rows.length };
      }
      if (sql.includes("INSERT INTO carlyx_operator_reconciliation_evidence") && options.failEvidence) {
        throw new Error("evidence_insert_failed");
      }
      return { rows: [], rowCount: 1 };
    },
    release: () => { released = true; },
  };
  return {
    pool: { connect: async () => client } as unknown as Pool,
    calls, isReleased: () => released,
  };
}

test("records decision and evidence in one transaction", async () => {
  const fake = makePool();
  const store = new PostgresOperatorAuditStore(fake.pool);
  assert.deepEqual(await store.recordDecision(input, now), { recorded: true });
  assert.equal(fake.calls[0]?.sql, "BEGIN");
  assert.match(fake.calls[1]?.sql ?? "", /FOR UPDATE/);
  assert.ok(fake.calls.some((call) => call.sql.includes("INSERT INTO carlyx_operator_reconciliation_audit")));
  assert.ok(fake.calls.some((call) => call.sql.includes("INSERT INTO carlyx_operator_reconciliation_evidence")));
  assert.equal(fake.calls.at(-1)?.sql, "COMMIT");
  assert.equal(fake.isReleased(), true);
});

test("refuses a fresh candidate before writing audit rows", async () => {
  const fake = makePool({ ledgerRows: [{ ...row, created_at: new Date(now - 1_000) }] });
  const store = new PostgresOperatorAuditStore(fake.pool);
  assert.deepEqual(await store.recordDecision(input, now), { recorded: false, reason: "candidate_not_reconcilable" });
  assert.equal(fake.calls.some((call) => call.sql.includes("INSERT INTO")), false);
  assert.equal(fake.calls.at(-1)?.sql, "ROLLBACK");
});

test("rolls back parent audit row when evidence insertion fails", async () => {
  const fake = makePool({ failEvidence: true });
  const store = new PostgresOperatorAuditStore(fake.pool);
  await assert.rejects(() => store.recordDecision(input, now), /evidence_insert_failed/);
  assert.equal(fake.calls.at(-1)?.sql, "ROLLBACK");
  assert.equal(fake.isReleased(), true);
});

test("does not write when ledger row is missing", async () => {
  const fake = makePool({ ledgerRows: [] });
  const store = new PostgresOperatorAuditStore(fake.pool);
  assert.deepEqual(await store.recordDecision(input, now), { recorded: false, reason: "ledger_row_missing" });
  assert.equal(fake.calls.some((call) => call.sql.includes("INSERT INTO")), false);
});
