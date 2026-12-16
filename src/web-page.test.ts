import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

test("CARLYX web welcome page contains the guided onboarding entry point", async () => {
  const html = await readFile(join(process.cwd(), "web", "index.html"), "utf8");
  assert.match(html, /CARLYX/);
  assert.match(html, /Commencer la configuration/);
  assert.match(html, /Assistant de configuration/);
  assert.match(html, /wizard-progress/);
});

test("CARLYX web page does not embed the operator API token", async () => {
  const html = await readFile(join(process.cwd(), "web", "index.html"), "utf8");
  assert.doesNotMatch(html, /API_TOKEN\s*[:=]/);
  assert.doesNotMatch(html, /Bearer\s+[A-Za-z0-9._-]{20,}/);
});
