import test from "node:test";
import assert from "node:assert/strict";
import { AdapterRegistry } from "../adapters/registry.js";
import { VirtualMasterAdapter } from "../adapters/virtual-master/adapter.js";
import { issueCoreAuthorizationProof } from "../engine/authorization-capability.js";

test("registry registers and retrieves the Virtual Master adapter", () => {
  const registry = new AdapterRegistry();
  const adapter = new VirtualMasterAdapter();
  registry.register(adapter);
  assert.equal(registry.get("virtual-master"), adapter);
  assert.equal(registry.list().length, 1);
});

test("registry rejects duplicate provider identifiers", () => {
  const registry = new AdapterRegistry();
  registry.register(new VirtualMasterAdapter());
  assert.throws(() => registry.register(new VirtualMasterAdapter()), /already registered/);
});

test("Virtual Master adapter fails closed until a verified agent is paired", async () => {
  const adapter = new VirtualMasterAdapter();
  const status = await adapter.status();
  assert.equal(status.availability, "needs_agent");
  const result = await adapter.execute({
    actionId: "action-1",
    missionId: "mission-1",
    approvalId: "approval-1",
    actionDigest: "digest",
    idempotencyKey: "idem-1",
    authorizationProof: issueCoreAuthorizationProof({ missionId: "mission-1", actionId: "action-1", actionDigest: "digest", idempotencyKey: "idem-1" }),
    command: "open_app",
    parameters: { packageName: "example.app" }
  });
  assert.equal(result.accepted, false);
});
