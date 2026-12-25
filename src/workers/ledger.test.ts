import test from "node:test";
import assert from "node:assert/strict";
import { InMemoryCommandLedger } from "./ledger.js";
import type { WorkerCommand } from "./protocol.js";

const command: WorkerCommand = {
  protocolVersion: 1,
  commandId: "11111111-1111-4111-8111-111111111111",
  workerId: "22222222-2222-4222-8222-222222222222",
  missionId: "33333333-3333-4333-8333-333333333333",
  actionId: "44444444-4444-4444-8444-444444444444",
  actionDigest: "sha256:" + "a".repeat(64),
  idempotencyKey: "mission-action-1",
  command: "browser.extract_text",
  parameters: { url: "https://example.com/" },
  issuedAt: "2026-12-24T20:00:00.000Z",
  expiresAt: "2026-12-24T20:01:00.000Z",
  requiredScopes: ["browser.read"],
};

test("blocks a duplicate action when Core reselects a different worker", async () => {
  const ledger = new InMemoryCommandLedger();
  const first = await ledger.reserve(command);
  const reselected = await ledger.reserve({
    ...command,
    workerId: "55555555-5555-4555-8555-555555555555",
    commandId: "66666666-6666-4666-8666-666666666666",
    issuedAt: "2026-12-24T20:00:10.000Z",
    expiresAt: "2026-12-24T20:01:10.000Z",
  });

  assert.equal(first.accepted, true);
  assert.deepEqual(reselected, { accepted: false, reason: "already_reserved" });
});

test("rejects a changed action payload under the same idempotency key", async () => {
  const ledger = new InMemoryCommandLedger();
  await ledger.reserve(command);
  const changed = await ledger.reserve({
    ...command,
    commandId: "66666666-6666-4666-8666-666666666666",
    parameters: { url: "https://different.example/" },
  });
  assert.deepEqual(changed, { accepted: false, reason: "idempotency_conflict" });
});
