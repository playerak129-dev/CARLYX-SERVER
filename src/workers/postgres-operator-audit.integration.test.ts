import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { PostgresOperatorAuditStore } from "./postgres-operator-audit.js";
import type { OperatorDecisionInput } from "./operator-reconciliation.js";

const databaseUrl = process.env.CARLYX_TEST_DATABASE_URL;

test("PostgreSQL audit schema enforces transactions, locking, and append-only behavior", {
  skip: !databaseUrl,
}, async (t) => {
  const admin = new Pool({ connectionString: databaseUrl, max: 2 });
  const schema = `carlyx_it_${randomUUID().replace(/-/g, "")}`;
  await admin.query(`CREATE SCHEMA ${schema}`);
  const pool = new Pool({
    connectionString: databaseUrl,
    max: 4,
    options: `-c search_path=${schema}`,
  });
  t.after(async () => {
    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  });

  await pool.query(readFileSync("db/schema/worker_command_ledger.sql", "utf8"));
  await pool.query(readFileSync("db/schema/operator_reconciliation_audit.sql", "utf8"));

  const workerId = randomUUID();
  const missionId = randomUUID();
  const commandId = randomUUID();
  const ledgerKey = "a".repeat(64);
  const actionDigest = "sha256:" + "b".repeat(64);
  const now = Date.now();

  async function insertLedgerRow(key: string, command: string) {
    await pool.query(
      `INSERT INTO carlyx_worker_command_ledger
        (ledger_key, worker_id, mission_id, action_id, idempotency_key,
         command_id, action_digest, payload_digest, command_payload, status, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,'reserved',$10)`,
      [key, workerId, missionId, randomUUID(), `idem-${command}`, command,
        actionDigest, "sha256:" + "d".repeat(64), JSON.stringify({ command: "read_text" }),
        new Date(now - 180_000)],
    );
  }
  await insertLedgerRow(ledgerKey, commandId);

  function decision(decisionId: string): OperatorDecisionInput {
    return {
      decisionId,
      ledgerKey,
      commandId,
      workerId,
      missionId,
      actionDigest,
      actorId: randomUUID(),
      resolution: "confirm_not_executed",
      evidenceDigests: ["sha256:" + "c".repeat(64)],
      rationale: "Independent worker audit proves no execution occurred.",
      decidedAt: new Date(now).toISOString(),
    };
  }

  const store = new PostgresOperatorAuditStore(pool);
  const concurrent = await Promise.all([
    store.recordDecision(decision(randomUUID()), now),
    store.recordDecision(decision(randomUUID()), now),
  ]);
  assert.equal(concurrent.filter((result) => result.recorded).length, 1);
  assert.equal(concurrent.filter((result) =>
    !result.recorded && result.reason === "ledger_already_resolved").length, 1);

  const auditCount = await pool.query(
    "SELECT count(*)::int AS count FROM carlyx_operator_reconciliation_audit",
  );
  const evidenceCount = await pool.query(
    "SELECT count(*)::int AS count FROM carlyx_operator_reconciliation_evidence",
  );
  assert.equal(auditCount.rows[0]?.count, 1);
  assert.equal(evidenceCount.rows[0]?.count, 1);

  await assert.rejects(
    () => pool.query("UPDATE carlyx_operator_reconciliation_audit SET rationale='tampered'"),
    /operator_audit_is_append_only/,
  );
  await assert.rejects(
    () => pool.query("DELETE FROM carlyx_operator_reconciliation_evidence"),
    /operator_audit_is_append_only/,
  );
  await assert.rejects(
    () => pool.query("TRUNCATE carlyx_operator_reconciliation_audit, carlyx_operator_reconciliation_evidence"),
    /operator_audit_is_append_only/,
  );

  const secondLedgerKey = "e".repeat(64);
  const secondCommandId = randomUUID();
  await insertLedgerRow(secondLedgerKey, secondCommandId);
  await assert.rejects(
    () => pool.query(
      `INSERT INTO carlyx_operator_reconciliation_audit
        (decision_id, ledger_key, command_id, worker_id, mission_id, action_digest,
         actor_id, resolution, rationale, decided_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'confirm_completed',$8,$9)`,
      [randomUUID(), secondLedgerKey, secondCommandId, workerId, missionId,
        actionDigest, randomUUID(), "Verified completion without attached evidence.",
        new Date(now).toISOString()],
    ),
    /operator_decision_requires_evidence/,
  );
});
