import test from "node:test";
import assert from "node:assert/strict";
import { usesDeviceCredentialRoute } from "./agent-route-auth.js";

test("allows device credentials only on the exact heartbeat route", () => {
  assert.equal(usesDeviceCredentialRoute("POST", "/v1/agents/device-1/heartbeat"), true);
  assert.equal(usesDeviceCredentialRoute("GET", "/v1/agents/device-1/heartbeat"), false);
  assert.equal(usesDeviceCredentialRoute("POST", "/v1/agents/device-1/heartbeat/extra"), false);
});

test("allows device credentials only on the exact command polling route", () => {
  assert.equal(usesDeviceCredentialRoute("GET", "/v1/agents/device-1/commands"), true);
  assert.equal(usesDeviceCredentialRoute("POST", "/v1/agents/device-1/commands"), false);
  assert.equal(usesDeviceCredentialRoute("GET", "/v1/agents/device-1/commands/extra"), false);
});

test("allows device credentials only on the exact command result route", () => {
  assert.equal(usesDeviceCredentialRoute("POST", "/v1/agents/device-1/commands/command-1/result"), true);
  assert.equal(usesDeviceCredentialRoute("GET", "/v1/agents/device-1/commands/command-1/result"), false);
  assert.equal(usesDeviceCredentialRoute("POST", "/v1/agents/device-1/commands/command-1/result/extra"), false);
});

test("does not exempt operator or unrelated routes from operator authentication", () => {
  assert.equal(usesDeviceCredentialRoute("POST", "/v1/agents/pair"), false);
  assert.equal(usesDeviceCredentialRoute("POST", "/v1/agents/pairing-challenges"), false);
  assert.equal(usesDeviceCredentialRoute("GET", "/v1/agents"), false);
  assert.equal(usesDeviceCredentialRoute("POST", "/v1/missions"), false);
  assert.equal(usesDeviceCredentialRoute("GET", "/ui/agents"), false);
});
