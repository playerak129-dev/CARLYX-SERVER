import test from "node:test";
import assert from "node:assert/strict";
import { checkMissionTransition } from "./transitions.js";

test("allows normal planning progression", () => {
  assert.deepEqual(
    checkMissionTransition("created", "interviewing", {
      approvalRequired: true,
      approvalGranted: false,
    }),
    { allowed: true },
  );
});

test("blocks execution when approval is required but absent", () => {
  const result = checkMissionTransition("planned", "running", {
    approvalRequired: true,
    approvalGranted: false,
  });

  assert.equal(result.allowed, false);
});

test("allows execution after explicit approval", () => {
  assert.deepEqual(
    checkMissionTransition("awaiting_approval", "running", {
      approvalRequired: true,
      approvalGranted: true,
    }),
    { allowed: true },
  );
});

test("rejects transitions out of completed missions", () => {
  const result = checkMissionTransition("completed", "running", {
    approvalRequired: false,
    approvalGranted: false,
  });

  assert.equal(result.allowed, false);
});

test("rejects skipping approval state for protected missions", () => {
  const result = checkMissionTransition("planned", "running", {
    approvalRequired: true,
    approvalGranted: false,
  });

  assert.equal(result.allowed, false);
});
