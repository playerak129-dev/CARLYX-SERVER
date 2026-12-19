import test from "node:test";
import assert from "node:assert/strict";
import { hostAllowed, isPublicAddress, validateBrowserCommand } from "../src/policy.js";

const workerId = "123e4567-e89b-42d3-a456-426614174000";
const base = {
  protocolVersion: 1,
  commandId: "123e4567-e89b-42d3-a456-426614174001",
  workerId,
  missionId: "123e4567-e89b-42d3-a456-426614174002",
  actionId: "123e4567-e89b-42d3-a456-426614174003",
  actionDigest: "sha256:" + "a".repeat(64),
  idempotencyKey: "browser-read-1",
  command: "browser.extract_text",
  parameters: { url: "https://docs.example.com", maxTextBytes: 4096 },
  issuedAt: "2026-12-18T00:00:00.000Z",
  expiresAt: "2026-12-18T00:01:00.000Z",
  requiredScopes: ["browser.read"],
};

test("host allowlist uses exact or subdomain boundaries", () => {
  assert.equal(hostAllowed("docs.example.com", ["example.com"]), true);
  assert.equal(hostAllowed("example.com.attacker.test", ["example.com"]), false);
});
test("rejects private, loopback and reserved IP ranges", () => {
  for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.2", "169.254.169.254", "::1", "fc00::1", "fe80::1"]) {
    assert.equal(isPublicAddress(ip), false, ip);
  }
  assert.equal(isPublicAddress("1.1.1.1"), true);
});
test("accepts only short-lived read-only browser commands", () => {
  const now = Date.parse("2026-12-18T00:00:30.000Z");
  assert.deepEqual(validateBrowserCommand(base, workerId, now), base.parameters);
  assert.throws(() => validateBrowserCommand({ ...base, command: "browser.click" }, workerId, now), /not_permitted/);
  assert.throws(() => validateBrowserCommand({ ...base, workerId: "123e4567-e89b-42d3-a456-426614174099" }, workerId, now), /identity_invalid/);
  assert.throws(() => validateBrowserCommand({ ...base, expiresAt: "2026-12-18T00:00:20.000Z" }, workerId, now), /expired/);
  assert.throws(() => validateBrowserCommand({ ...base, parameters: { ...base.parameters, script: "x" } }, workerId, now), /unknown_fields/);
});


test("normalizes trailing DNS dots in allowlist comparisons", () => {
  assert.equal(hostAllowed("docs.example.com.", ["example.com."]), true);
});

test("enforces the database idempotency bound and exact browser scope", () => {
  const now = Date.parse("2026-12-18T00:00:30.000Z");
  assert.throws(() => validateBrowserCommand({ ...base, idempotencyKey: "x".repeat(129) }, workerId, now), /not_permitted/);
  assert.throws(() => validateBrowserCommand({ ...base, requiredScopes: ["browser.read", "admin"] }, workerId, now), /not_permitted/);
  assert.throws(() => validateBrowserCommand({ ...base, parameters: { url: 42 } }, workerId, now), /unknown_fields/);
});
