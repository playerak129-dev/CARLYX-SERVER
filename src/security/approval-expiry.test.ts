import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_APPROVAL_TTL_MS, MAX_APPROVAL_TTL_MS, resolveApprovalExpiry } from "./approval-expiry.js";

const now = new Date("2026-12-15T12:00:00.000Z");

test("defaults approvals to a five-minute expiry", () => {
  assert.equal(resolveApprovalExpiry(undefined, now), new Date(now.getTime() + DEFAULT_APPROVAL_TTL_MS).toISOString());
});

test("accepts an explicit expiry within the allowed window", () => {
  assert.equal(resolveApprovalExpiry(new Date(now.getTime() + 10 * 60_000).toISOString(), now), new Date(now.getTime() + 10 * 60_000).toISOString());
});

test("rejects expired approvals", () => {
  assert.throws(() => resolveApprovalExpiry(new Date(now.getTime() - 1).toISOString(), now), /future date/);
});

test("rejects approvals longer than fifteen minutes", () => {
  assert.equal(MAX_APPROVAL_TTL_MS, 15 * 60_000);
  assert.throws(() => resolveApprovalExpiry(new Date(now.getTime() + MAX_APPROVAL_TTL_MS + 1).toISOString(), now), /15 minutes/);
});

test("rejects invalid expiry values", () => {
  assert.throws(() => resolveApprovalExpiry("not-a-date", now), /future date/);
});
