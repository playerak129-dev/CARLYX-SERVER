import test from "node:test";
import assert from "node:assert/strict";
import type { Pool } from "pg";
import { createPostgresWorkerDispatchService } from "./postgres-dispatch.js";
import { issueCoreAuthorizationProof } from "../engine/authorization-capability.js";

const action = {
  missionId: "123e4567-e89b-42d3-a456-426614174001",
  actionId: "123e4567-e89b-42d3-a456-426614174002",
  actionDigest: "sha256:" + "a".repeat(64),
  idempotencyKey: "mission-action-1",
  authorizationProof: issueCoreAuthorizationProof({ missionId: "123e4567-e89b-42d3-a456-426614174001", actionId: "123e4567-e89b-42d3-a456-426614174002", actionDigest: "sha256:" + "a".repeat(64), idempotencyKey: "mission-action-1" }),
  environment: "browser" as const,
  command: "browser.extract_text" as const,
  parameters: { url: "https://docs.example.com/" },
};

test("composes PostgreSQL registry and ledger without querying or starting execution", () => {
  let queries = 0;
  const pool = {
    query: async () => { queries++; return { rows: [], rowCount: 0 }; },
    connect: async () => { throw new Error("ledger_should_not_be_used_without_a_worker"); },
  } as unknown as Pool;
  const service = createPostgresWorkerDispatchService(pool, async () => null);
  assert.ok(service);
  assert.equal(queries, 0);
});

test("uses the durable registry as the dispatch worker source", async () => {
  const statements: string[] = [];
  const pool = {
    query: async (sql: string) => {
      statements.push(sql);
      return { rows: [], rowCount: 0 };
    },
    connect: async () => { throw new Error("ledger_should_not_be_used_without_a_selected_worker"); },
  } as unknown as Pool;
  const service = createPostgresWorkerDispatchService(pool, async () => null);
  const outcome = await service.dispatch(action);
  assert.equal(outcome.status, "not_dispatchable");
  assert.equal(statements.length, 1);
  assert.match(statements[0]!, /FROM carlyx_workers/);
});

test("requires a trusted transport secret resolver", () => {
  const pool = { query: async () => ({ rows: [], rowCount: 0 }), connect: async () => ({}) } as unknown as Pool;
  assert.throws(
    () => createPostgresWorkerDispatchService(pool, null as never),
    /worker_dispatch_secret_resolver_required/,
  );
});
