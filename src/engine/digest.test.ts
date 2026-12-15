import test from "node:test";
import assert from "node:assert/strict";
import { computeActionDigest, sealAction } from "./digest.js";
const base = { id: "a1", title: "Open app", risk: "reversible" as const, command: "open_app", parameters: { packageName: "com.example.app" }, idempotencyKey: "idem-1" };
test("action digest is stable regardless of object key order", () => {
 const a = sealAction("mission-1", base);
 const b = sealAction("mission-1", { ...base, parameters: { packageName: "com.example.app" } });
 assert.equal(a.digest, b.digest);
 assert.equal(computeActionDigest("mission-1", a), a.digest);
});
test("changing a target changes the digest", () => {
 const a = sealAction("mission-1", base);
 const changed = { ...base, parameters: { packageName: "com.other.app" } };
 assert.notEqual(a.digest, computeActionDigest("mission-1", changed));
});
