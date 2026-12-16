import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

test("CARLYX prototype exposes the complete workspace navigation", async () => {
  const html = await readFile(join(process.cwd(), "web", "index.html"), "utf8");
  for (const page of ["overview", "missions", "new", "integrations", "activity", "settings"]) {
    assert.match(html, new RegExp('id="page-' + page + '"'));
  }
  assert.match(html, /mission-form/);
  assert.match(html, /mission-search/);
  assert.match(html, /mobilebar/);
});

test("CARLYX prototype clearly limits mission actions to local drafts", async () => {
  const html = await readFile(join(process.cwd(), "web", "index.html"), "utf8");
  assert.match(html, /Brouillon enregistré dans cette session/);
  assert.match(html, /Aucune action externe n'est exécutée/);
  assert.match(html, /Authentification/);
  assert.doesNotMatch(html, /API_TOKEN\s*[:=]/);
  assert.doesNotMatch(html, /Bearer\s+[A-Za-z0-9._-]{20,}/);
});

test("CARLYX prototype escapes user-entered mission text before rendering", async () => {
  const html = await readFile(join(process.cwd(), "web", "index.html"), "utf8");
  assert.match(html, /function escapeHTML/);
  assert.match(html, /escapeHTML\(m\.goal\)/);
});
