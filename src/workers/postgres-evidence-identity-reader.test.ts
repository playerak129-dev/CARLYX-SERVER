import test from "node:test";
import assert from "node:assert/strict";
import type { Pool } from "pg";
import { PostgresDurableCommandIdentityReader } from "./postgres-evidence-identity-reader.js";
import type { EvidenceIdentity } from "./evidence-assurance.js";

const identity: EvidenceIdentity = {
  missionId: "123e4567-e89b-42d3-a456-426614174100",
  actionId: "123e4567-e89b-42d3-a456-426614174101",
  commandId: "123e4567-e89b-42d3-a456-426614174102",
  workerId: "123e4567-e89b-42d3-a456-426614174103",
  actionDigest: "sha256:" + "a".repeat(64),
  idempotencyKey: "browser-nav-001",
};

test("reads the complete durable identity by command ID only", async () => {
  let sql = "";
  let values: unknown[] = [];
  const pool = {
    query: async (statement: string, parameters: unknown[]) => {
      sql = statement;
      values = parameters;
      return {
        rowCount: 1,
        rows: [{
          mission_id: identity.missionId,
          action_id: identity.actionId,
          command_id: identity.commandId,
          worker_id: identity.workerId,
          action_digest: identity.actionDigest,
          idempotency_key: identity.idempotencyKey,
        }],
      };
    },
  } as unknown as Pool;

  const reader = new PostgresDurableCommandIdentityReader(pool);
  assert.deepEqual(await reader.read(identity), identity);
  assert.match(sql, /WHERE command_id = \$1/);
  assert.doesNotMatch(sql, /mission_id\s*=|action_id\s*=|worker_id\s*=|action_digest\s*=|idempotency_key\s*=/);
  assert.deepEqual(values, [identity.commandId]);
});

test("returns the durable tuple unchanged so the Core verifier can detect substitution", async () => {
  const pool = {
    query: async () => ({
      rowCount: 1,
      rows: [{
        mission_id: identity.missionId,
        action_id: identity.actionId,
        command_id: identity.commandId,
        worker_id: "123e4567-e89b-42d3-a456-426614174199",
        action_digest: identity.actionDigest,
        idempotency_key: identity.idempotencyKey,
      }],
    }),
  } as unknown as Pool;

  const reader = new PostgresDurableCommandIdentityReader(pool);
  const durable = await reader.read(identity);
  assert.ok(durable);
  assert.notEqual(durable.workerId, identity.workerId);
});

test("fails closed for invalid requested identities and absent or ambiguous rows", async () => {
  let queried = false;
  const emptyPool = {
    query: async () => {
      queried = true;
      return { rowCount: 0, rows: [] };
    },
  } as unknown as Pool;
  const reader = new PostgresDurableCommandIdentityReader(emptyPool);
  assert.equal(await reader.read({ ...identity, commandId: "not-a-uuid" }), null);
  assert.equal(queried, false);
  assert.equal(await reader.read(identity), null);

  const duplicatePool = {
    query: async () => ({ rowCount: 2, rows: [{}, {}] }),
  } as unknown as Pool;
  assert.equal(await new PostgresDurableCommandIdentityReader(duplicatePool).read(identity), null);
});
