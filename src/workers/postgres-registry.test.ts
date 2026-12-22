import test from "node:test";
import assert from "node:assert/strict";
import { PostgresWorkerRegistry } from "./postgres-registry.js";
function poolStub(rows: unknown[] = []) {
  const calls: Array<{sql:string; values:unknown[]}> = [];
  return { calls, async query(sql:string, values:unknown[] = []) { calls.push({sql,values}); return { rows, rowCount: rows.length }; } };
}
const row = { id:"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", kind:"browser", environment:"browser", state:"offline", scopes:["browser.read"], last_seen_at:null };

test("provisions a browser worker with a one-time opaque credential and stores only its digest", async () => {
  const pool = poolStub([row]); const registry = new PostgresWorkerRegistry(pool as never);
  const result = await registry.provision({ kind:"browser", environment:"browser", scopes:["browser.read"], endpoint:"https://worker.example.com/internal/execute" });
  assert.match(result.token,/^[A-Za-z0-9_-]{43}$/);
  assert.equal(result.worker.id,row.id);
  assert.equal(pool.calls[0]!.values[5],"https://worker.example.com/internal/execute");
  assert.notEqual(pool.calls[0]!.values[6],result.token);
  assert.match(String(pool.calls[0]!.values[6]),/^[a-f0-9]{64}$/);
});

test("rejects scope escalation, mismatched environment and unsafe endpoints", async () => {
  const registry = new PostgresWorkerRegistry(poolStub([row]) as never);
  await assert.rejects(registry.provision({kind:"browser",environment:"browser",scopes:["*"]}),/worker_provision_input_invalid/);
  await assert.rejects(registry.provision({kind:"browser",environment:"android_device",scopes:[]}),/worker_provision_input_invalid/);
  await assert.rejects(registry.provision({kind:"browser",environment:"browser",scopes:[],endpoint:"http://worker.example.com/internal/execute"}),/worker_endpoint_unsafe/);
  for (const endpoint of ["https://127.0.0.1/internal/execute","https://2130706433/internal/execute","https://[::1]/internal/execute","https://localhost./internal/execute"]) {\n    await assert.rejects(registry.provision({kind:"browser",environment:"browser",scopes:[],endpoint}),/worker_endpoint_unsafe/);\n  }
});

test("authenticates only opaque tokens and maps heartbeat metadata", async () => {
  const pool = poolStub([row]); const registry = new PostgresWorkerRegistry(pool as never);
  assert.equal(await registry.authenticate("not-a-token"),null);
  const worker = await registry.authenticate("A".repeat(43));
  assert.equal(worker?.state,"offline");
  assert.equal(await registry.heartbeat(row.id),true);
  assert.equal(await registry.revoke(row.id),true);
});
