import test from "node:test";
import assert from "node:assert/strict";
import {
  createOperatorSessionToken,
  isOperatorId,
  verifyOperatorSessionToken,
} from "./operator-session.js";

const operatorId = "123e4567-e89b-42d3-a456-426614174000";
const secret = "a-long-prototype-access-secret-value";
const now = 1_800_000_000;

test("creates and verifies a signed operator-bound session", () => {
  const token = createOperatorSessionToken(operatorId, now + 3600, secret);
  assert.equal(verifyOperatorSessionToken(token, secret, now), operatorId);
});

test("rejects modified identity, expiry, signature, and secret", () => {
  const token = createOperatorSessionToken(operatorId, now + 3600, secret);
  const parts = token.split(".");
  assert.equal(verifyOperatorSessionToken(`123e4567-e89b-42d3-a456-426614174001.${parts[1]}.${parts[2]}`, secret, now), null);
  assert.equal(verifyOperatorSessionToken(`${parts[0]}.${now + 3601}.${parts[2]}`, secret, now), null);
  assert.equal(verifyOperatorSessionToken(token, "different-long-secret-value", now), null);
  const tampered = token.slice(0, -1) + (token.endsWith("0") ? "1" : "0");
  assert.equal(verifyOperatorSessionToken(tampered, secret, now), null);
});

test("rejects expired, excessively long, malformed, or weakly configured sessions", () => {
  assert.equal(verifyOperatorSessionToken(createOperatorSessionToken(operatorId, now, secret), secret, now), null);
  assert.equal(verifyOperatorSessionToken(createOperatorSessionToken(operatorId, now + 100_000, secret), secret, now), null);
  assert.equal(verifyOperatorSessionToken("not-a-token", secret, now), null);
  assert.equal(verifyOperatorSessionToken(undefined, secret, now), null);
  assert.equal(verifyOperatorSessionToken(createOperatorSessionToken(operatorId, now + 3600, secret), "short", now), null);
  assert.equal(isOperatorId("not-a-uuid"), false);
  assert.throws(() => createOperatorSessionToken("not-a-uuid", now + 3600, secret), /operator_session_configuration_invalid/);
});
