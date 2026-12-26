import test from "node:test";
import assert from "node:assert/strict";
import { isPublicRoutableAddress, resolvePublicHostname } from "./egress-policy.js";
import { lookup } from "node:dns/promises";

test("accepts representative globally routable IPv4 and IPv6 addresses", () => {
  assert.equal(isPublicRoutableAddress("1.1.1.1"), true);
  assert.equal(isPublicRoutableAddress("8.8.8.8"), true);
  assert.equal(isPublicRoutableAddress("2606:4700:4700::1111"), true);
});

test("rejects private, loopback, link-local, shared, documentation and reserved IPv4", () => {
  for (const address of [
    "0.0.0.0", "10.0.0.1", "100.64.0.1", "127.0.0.1",
    "169.254.169.254", "172.16.0.1", "192.0.2.1",
    "192.168.1.1", "198.18.0.1", "198.51.100.1",
    "203.0.113.1", "224.0.0.1", "240.0.0.1",
  ]) assert.equal(isPublicRoutableAddress(address), false, address);
});

test("rejects non-global IPv6 and IPv4-mapped private IPv6", () => {
  for (const address of [
    "::", "::1", "::ffff:127.0.0.1", "::ffff:192.168.1.1",
    "64:ff9b:1::1", "100::1", "2001:db8::1",
    "2002::1", "fc00::1", "fe80::1", "ff02::1",
  ]) assert.equal(isPublicRoutableAddress(address), false, address);
});

test("resolves all DNS answers and rejects a mixed public/private answer set", async () => {
  const resolver = (async () => [
    { address: "1.1.1.1", family: 4 },
    { address: "10.0.0.8", family: 4 },
  ]) as unknown as typeof lookup;
  await assert.rejects(resolvePublicHostname("worker.example.test", resolver), /unsafe_dns_answer/);
});

test("returns all validated public DNS answers", async () => {
  const resolver = (async () => [
    { address: "1.1.1.1", family: 4 },
    { address: "2606:4700:4700::1111", family: 6 },
  ]) as unknown as typeof lookup;
  assert.deepEqual(await resolvePublicHostname("worker.example.test", resolver), [
    { address: "1.1.1.1", family: 4 },
    { address: "2606:4700:4700::1111", family: 6 },
  ]);
});

test("rejects literal IP hostnames before DNS resolution", async () => {
  await assert.rejects(resolvePublicHostname("127.0.0.1"), /unsafe_hostname/);
});
