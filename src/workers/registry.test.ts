import test from "node:test";
import assert from "node:assert/strict";
import { selectWorkerTarget, type RegisteredWorker } from "./registry.js";
const now = Date.parse("2026-12-18T12:00:00.000Z");
const workers: RegisteredWorker[] = [
  { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", kind: "browser", environment: "browser", state: "ready", scopes: ["browser:inspect"], lastSeenAt: "2026-12-18T11:59:30.000Z" },
  { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", kind: "browser", environment: "browser", state: "ready", scopes: ["browser:inspect", "browser:navigate"], lastSeenAt: "2026-12-18T11:59:45.000Z" },
];
test("selects a healthy worker with all required scopes deterministically", () => {
  const result = selectWorkerTarget(workers, { environment: "browser", requiredScopes: ["browser:inspect"] }, now);
  assert.equal(result.selected, true);
  if (result.selected) assert.equal(result.worker.id, "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
});
test("does not select a worker missing a required scope", () => {
  assert.deepEqual(selectWorkerTarget(workers, { environment: "browser", requiredScopes: ["browser:publish"] }, now), { selected: false, reason: "missing_scope" });
});
test("rejects stale, revoked and wrong-environment workers", () => {
  assert.deepEqual(selectWorkerTarget([], { environment: "browser", requiredScopes: [] }, now), { selected: false, reason: "no_matching_worker" });
  const stale = [{ ...workers[0]!, lastSeenAt: "2026-12-18T11:50:00.000Z" }];
  assert.deepEqual(selectWorkerTarget(stale, { environment: "browser", requiredScopes: [] }, now), { selected: false, reason: "worker_not_healthy" });
  const revoked = [{ ...workers[0]!, state: "revoked" as const }];
  assert.deepEqual(selectWorkerTarget(revoked, { environment: "browser", requiredScopes: [] }, now), { selected: false, reason: "worker_not_healthy" });
});

test("rejects heartbeats too far in the future and accepts bounded clock skew", () => {
  const base = workers[0]!;
  const tooFarAhead = [{ ...base, lastSeenAt: new Date(now + 30_001).toISOString() }];
  assert.deepEqual(selectWorkerTarget(tooFarAhead, {
    environment: "browser", requiredScopes: ["browser:inspect"],
  }, now), { selected: false, reason: "worker_not_healthy" });

  const slightSkew = [{ ...base, lastSeenAt: new Date(now + 30_000).toISOString() }];
  const result = selectWorkerTarget(slightSkew, {
    environment: "browser", requiredScopes: ["browser:inspect"],
  }, now);
  assert.equal(result.selected, true);
});

test("requires every requested scope and never crosses worker environments", () => {
  assert.deepEqual(selectWorkerTarget(workers, {
    environment: "browser", requiredScopes: ["browser:inspect", "browser:publish"],
  }, now), { selected: false, reason: "missing_scope" });

  const android = [{ ...workers[0]!, kind: "android" as const, environment: "android_virtual" as const }];
  assert.deepEqual(selectWorkerTarget(android, {
    environment: "browser", requiredScopes: [],
  }, now), { selected: false, reason: "no_matching_worker" });
});
