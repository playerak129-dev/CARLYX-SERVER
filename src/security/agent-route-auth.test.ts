import test from "node:test";
import assert from "node:assert/strict";
import { usesDeviceCredentialRoute } from "./agent-route-auth.js";

const deviceId = "123e4567-e89b-42d3-a456-426614174000";
const commandId = "123e4567-e89b-42d3-a456-426614174001";

test("allows device credentials only on the exact heartbeat route", () => {
  assert.equal(usesDeviceCredentialRoute("POST", `/v1/agents/${deviceId}/heartbeat`), true);
  assert.equal(usesDeviceCredentialRoute("GET", `/v1/agents/${deviceId}/heartbeat`), false);
  assert.equal(usesDeviceCredentialRoute("POST", `/v1/agents/${deviceId}/heartbeat/extra`), false);
});

test("allows device credentials only on the exact command polling route", () => {
  assert.equal(usesDeviceCredentialRoute("GET", `/v1/agents/${deviceId}/commands`), true);
  assert.equal(usesDeviceCredentialRoute("POST", `/v1/agents/${deviceId}/commands`), false);
  assert.equal(usesDeviceCredentialRoute("GET", `/v1/agents/${deviceId}/commands/extra`), false);
});

test("allows device credentials only on the exact command result route", () => {
  assert.equal(usesDeviceCredentialRoute("POST", `/v1/agents/${deviceId}/commands/${commandId}/result`), true);
  assert.equal(usesDeviceCredentialRoute("GET", `/v1/agents/${deviceId}/commands/${commandId}/result`), false);
  assert.equal(usesDeviceCredentialRoute("POST", `/v1/agents/${deviceId}/commands/${commandId}/result/extra`), false);
});

test("does not exempt malformed identifiers or path variants", () => {
  assert.equal(usesDeviceCredentialRoute("POST", "/v1/agents/device-1/heartbeat"), false);
  assert.equal(usesDeviceCredentialRoute("POST", `/v1/agents/${deviceId}/heartbeat%2Fextra`), false);
  assert.equal(usesDeviceCredentialRoute("POST", `/v1/agents/${deviceId}/commands/not-a-uuid/result`), false);
  assert.equal(usesDeviceCredentialRoute("POST", `/v1/agents/${deviceId}/heartbeat/`), false);
  assert.equal(usesDeviceCredentialRoute("POST", `/v1//agents/${deviceId}/heartbeat`), false);
});

test("does not exempt operator or unrelated routes from operator authentication", () => {
  assert.equal(usesDeviceCredentialRoute("POST", "/v1/agents/pair"), false);
  assert.equal(usesDeviceCredentialRoute("POST", "/v1/agents/pairing-challenges"), false);
  assert.equal(usesDeviceCredentialRoute("GET", "/v1/agents"), false);
  assert.equal(usesDeviceCredentialRoute("POST", "/v1/missions"), false);
  assert.equal(usesDeviceCredentialRoute("GET", "/ui/agents"), false);
});
