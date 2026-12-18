import test from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { BrowserAdapter } from "./adapter.js";
import type { ApprovedAction } from "../types.js";

const fixtureHtml = `<!doctype html><html><body>
<h1 id="heading">CARLYX fixture</h1>
<button id="advance" onclick="document.querySelector('#result').textContent='clicked'">Continue</button>
<p id="result">waiting</p>
<a id="external" href="https://example.com/">external</a>
</body></html>`;

async function fixture(): Promise<{ server: Server; origin: string; close: () => Promise<void> }> {
  const server = createServer((request, response) => {
    if (request.url === "/redirect") {
      response.writeHead(302, { location: "http://127.0.0.1:1/private" });
      response.end();
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(fixtureHtml);
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Fixture server did not bind.");
  const origin = `http://127.0.0.1:${address.port}`;
  return { server, origin, close: () => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())) };
}

function action(command: string, parameters: Record<string, unknown>): ApprovedAction {
  return { actionId: "a1", missionId: "fixture", actionDigest: "fixture-digest", idempotencyKey: "fixture-idem", command, parameters };
}

test("browser adapter is disabled by default", async () => {
  const adapter = new BrowserAdapter({ allowedOrigins: ["http://127.0.0.1:3000"], allowLocalhostForTests: true });
  assert.equal((await adapter.status()).availability, "unavailable");
  const result = await adapter.execute(action("browser_navigate", { url: "http://127.0.0.1:3000/" }));
  assert.equal(result.accepted, false);
});

test("browser adapter navigates only to the local allowlisted fixture", async () => {
  const server = await fixture();
  try {
    const adapter = new BrowserAdapter({ enabled: true, allowedOrigins: [server.origin], allowLocalhostForTests: true });
    assert.equal((await adapter.status()).availability, "ready");
    const result = await adapter.execute(action("browser_navigate", { url: server.origin }));
    assert.equal(result.accepted, true, result.reason);
    const read = await adapter.execute(action("browser_read_text", { url: server.origin, selector: "#heading" }));
    assert.equal(read.accepted, true, read.reason);
    const click = await adapter.execute(action("browser_click", { url: server.origin, selector: "#advance" }));
    assert.equal(click.accepted, true, click.reason);
  } finally { await server.close(); }
});

test("browser adapter rejects an origin outside the allowlist", async () => {
  const server = await fixture();
  try {
    const adapter = new BrowserAdapter({ enabled: true, allowedOrigins: [server.origin], allowLocalhostForTests: true });
    const result = await adapter.execute(action("browser_navigate", { url: "https://example.com/" }));
    assert.equal(result.accepted, false);
    assert.match(result.reason, /not allowlisted/i);
  } finally { await server.close(); }
});

test("browser adapter rejects cross-origin redirects", async () => {
  const server = await fixture();
  try {
    const adapter = new BrowserAdapter({ enabled: true, allowedOrigins: [server.origin], allowLocalhostForTests: true });
    const result = await adapter.execute(action("browser_navigate", { url: server.origin + "/redirect" }));
    assert.equal(result.accepted, false);
  } finally { await server.close(); }
});

test("browser adapter rejects malformed commands and selectors", async () => {
  const server = await fixture();
  try {
    const adapter = new BrowserAdapter({ enabled: true, allowedOrigins: [server.origin], allowLocalhostForTests: true });
    const malformed = await adapter.execute(action("browser_click", { selector: "" }));
    assert.equal(malformed.accepted, false);
    const unsupported = await adapter.execute(action("run_shell", {}));
    assert.equal(unsupported.accepted, false);
  } finally { await server.close(); }
});

test("browser adapter enforces a bounded timeout", async () => {
  const server = await fixture();
  try {
    const adapter = new BrowserAdapter({ enabled: true, allowedOrigins: [server.origin], allowLocalhostForTests: true, timeoutMs: 15_000 });
    const result = await adapter.execute(action("browser_read_text", { selector: "#does-not-exist" }));
    assert.equal(result.accepted, false);
    assert.match(result.reason, /timeout|waiting|visible/i);
  } finally { await server.close(); }
});
