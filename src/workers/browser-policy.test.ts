import test from "node:test";
import assert from "node:assert/strict";
import { validateBrowserReadCommand, validateBrowserUrl } from "./browser-policy.js";

const policy = { allowedHosts: ["example.com", "docs.example.org"] };

test("allows HTTPS on explicitly allowed host and its subdomains", () => {
  const url = validateBrowserUrl("https://guide.example.com/path#section", policy);
  assert.equal(url.toString(), "https://guide.example.com/path");
});

test("rejects unapproved hosts and deceptive suffixes", () => {
  assert.throws(() => validateBrowserUrl("https://example.com.attacker.test", policy), /browser_host_not_allowed/);
  assert.throws(() => validateBrowserUrl("https://attacker.com", policy), /browser_host_not_allowed/);
});

test("rejects insecure, credentialed, local and IP-literal destinations", () => {
  for (const url of [
    "http://example.com", "https://user:pass@example.com",
    "https://localhost", "https://printer.local",
    "https://127.0.0.1", "https://192.168.1.10",
    "https://[::1]", "https://example.com:8443",
  ]) assert.throws(() => validateBrowserUrl(url, policy));
});

test("accepts only passive read commands and bounded output", () => {
  assert.deepEqual(
    validateBrowserReadCommand({ command: "extract_text", url: "https://docs.example.org/start", maxTextBytes: 4096 }, policy),
    { command: "extract_text", url: "https://docs.example.org/start", maxTextBytes: 4096 },
  );
  assert.throws(() => validateBrowserReadCommand({ command: "click", url: "https://example.com" }, policy), /browser_command_not_permitted/);
  assert.throws(() => validateBrowserReadCommand({ command: "navigate", url: "https://example.com", script: "alert(1)" }, policy), /browser_command_unknown_fields/);
  assert.throws(() => validateBrowserReadCommand({ command: "navigate", url: "https://example.com", maxTextBytes: 99999 }, policy), /browser_command_invalid_limit/);
});
