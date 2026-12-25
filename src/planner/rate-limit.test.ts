import test from "node:test";
import assert from "node:assert/strict";
import { FixedWindowRateLimiter } from "./rate-limit.js";

test("allows requests up to the fixed-window limit", () => {
  const limiter = new FixedWindowRateLimiter(2, 60_000);
  assert.equal(limiter.consume("client", 1_000), null);
  assert.equal(limiter.consume("client", 2_000), null);
  assert.equal(limiter.consume("client", 3_000), 58);
});

test("resets a client bucket after its window expires", () => {
  const limiter = new FixedWindowRateLimiter(1, 10_000);
  assert.equal(limiter.consume("client", 1_000), null);
  assert.equal(limiter.consume("client", 2_000), 9);
  assert.equal(limiter.consume("client", 11_000), null);
});

test("keeps clients isolated", () => {
  const limiter = new FixedWindowRateLimiter(1, 60_000);
  assert.equal(limiter.consume("first", 1_000), null);
  assert.equal(limiter.consume("second", 1_000), null);
  assert.equal(limiter.consume("first", 2_000), 59);
});

test("rejects invalid limiter configuration and empty keys", () => {
  assert.throws(() => new FixedWindowRateLimiter(0, 60_000));
  const limiter = new FixedWindowRateLimiter(1, 60_000);
  assert.throws(() => limiter.consume(" "));
});

test("bounds the number of tracked clients", () => {
  const limiter = new FixedWindowRateLimiter(1, 60_000, 2);
  limiter.consume("first", 1_000);
  limiter.consume("second", 1_000);
  limiter.consume("third", 1_000);
  assert.equal(limiter.consume("third", 2_000), 59);
});
