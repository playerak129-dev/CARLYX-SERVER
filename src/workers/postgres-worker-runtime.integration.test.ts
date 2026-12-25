import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID, createHash } from "node:crypto";
import { Pool } from "pg";
import { PostgresWorkerRegistry } from "./postgres-registry.js";
import { PostgresCommandLedger } from "./postgres-ledger.js";
import type { WorkerCommand, WorkerResult } from "./protocol.js";

const databaseUrl = process.env.CARLYX_TEST_DATABASE_URL;
const sha = (value: string) => "sha256:" + createHash("sha256").update(value).digest("hex");

test("PostgreSQL worker registry and command ledger persist credentials, revocation and idempotency", { skip: !databaseUrl }, async t => {
  const admin = new Pool({ connectionString: databaseUrl, max: 2 });
  const schema = "carlyx_worker_it_" + randomUUID().replace(/-/g, "");
  await admin.query(`CREATE SCHEMA ${schema}`);
  const pool = new Pool({ connectionString: databaseUrl, max: 6, options: `-c search_path=${schema}` });
  t.after(async () => {
    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  });

  await pool.query(readFileSync("db/schema/worker_registry.sql", "utf8"));
  await pool.query(readFileSync("db/schema/worker_command_ledger.sql", "utf8"));

  const registry = new PostgresWorkerRegistry(pool);
  const provisioned = await registry.provision({
    kind: "browser", environment: "browser", scopes: ["browser.read"],
    endpoint: "https://worker.example.com/internal/execute",
  });
  assert.match(provisioned.token, /^[A-Za-z0-9_-]{43}$/);
  const stored = await pool.query<{ credential_digest: string }>(
    "SELECT credential_digest FROM carlyx_workers WHERE id=$1", [provisioned.worker.id],
  );
  assert.equal(stored.rows[0]?.credential_digest, createHash("sha256").update(provisioned.token).digest("hex"));
  assert.notEqual(stored.rows[0]?.credential_digest, provisioned.token);
  assert.equal((await registry.authenticate(provisioned.token))?.id, provisioned.worker.id);
  assert.equal(await registry.heartbeat(provisioned.worker.id), true);
  assert.equal((await registry.list()).find(worker => worker.id === provisioned.worker.id)?.state, "ready");

  const now = Date.now();
  const command: WorkerCommand = {
    protocolVersion: 1, commandId: randomUUID(), workerId: provisioned.worker.id,
    missionId: randomUUID(), actionId: randomUUID(), actionDigest: sha("approved-action"),
    idempotencyKey: "integration-ledger-1", command: "browser.extract_text",
    parameters: { url: "https://docs.example.com/" },
    issuedAt: new Date(now).toISOString(), expiresAt: new Date(now + 60_000).toISOString(),
    requiredScopes: ["browser.read"],
  };
  const ledger = new PostgresCommandLedger(pool);
  const first = await ledger.reserve(command);
  assert.equal(first.accepted, true);
  if (!first.accepted) return;
  assert.deepEqual(await ledger.reserve(command), { accepted: false, reason: "already_reserved" });
  assert.deepEqual(await ledger.reserve({ ...command, parameters: { url: "https://other.example.com/" } }),
    { accepted: false, reason: "idempotency_conflict" });

  const result: WorkerResult = {
    protocolVersion: 1, commandId: command.commandId, workerId: command.workerId,
    actionDigest: command.actionDigest, status: "completed",
    startedAt: new Date(now + 1_000).toISOString(), finishedAt: new Date(now + 2_000).toISOString(),
    durationMs: 1_000, evidence: { kind: "text", value: "verified test evidence" },
  };
  assert.equal(await ledger.recordResult(first.key, result), true);
  assert.equal(await ledger.recordResult(first.key, result), false);
  const persisted = await pool.query<{ status: string; result_payload: WorkerResult | null }>(
    "SELECT status,result_payload FROM carlyx_worker_command_ledger WHERE ledger_key=$1", [first.key],
  );
  assert.equal(persisted.rows[0]?.status, "completed");
  assert.equal(persisted.rows[0]?.result_payload?.evidence?.value, "verified test evidence");

  assert.equal(await registry.revoke(provisioned.worker.id), true);
  assert.equal(await registry.authenticate(provisioned.token), null);
  assert.equal((await registry.list()).some(worker => worker.id === provisioned.worker.id), false);
});
