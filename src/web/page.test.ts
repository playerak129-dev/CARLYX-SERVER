import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

test("CARLYX prototype exposes the complete workspace navigation", async () => {
  const html = await readFile(join(process.cwd(), "web", "index.html"), "utf8");
  for (const page of ["overview", "missions", "new", "execution", "integrations", "activity", "settings"]) {
    assert.match(html, new RegExp('id="page-' + page + '"'));
  }
  assert.match(html, /mission-form/);
  assert.match(html, /mission-search/);
  assert.match(html, /mobilebar/);
  assert.match(html, /access-gate/);
});

test("CARLYX dashboard delegates persistence to the protected server API", async () => {
  const html = await readFile(join(process.cwd(), "web", "index.html"), "utf8");
  const script = await readFile(join(process.cwd(), "web", "app.js"), "utf8");
  assert.match(html, /app\.js/);
  assert.match(html, /Clé d'accès opérateur/);
  assert.match(script, /\/ui\/session/);
  assert.match(script, /\/ui\/missions/);
  assert.match(script, /credentials:"same-origin"/);
  assert.match(script, /escapeHTML/);
  assert.doesNotMatch(html + script, /API_TOKEN\s*[:=]/);
  assert.doesNotMatch(html + script, /Bearer\s+[A-Za-z0-9._-]{20,}/);
});

test("CARLYX renders mission content through HTML escaping", async () => {
  const script = await readFile(join(process.cwd(), "web", "app.js"), "utf8");
  assert.match(script, /escapeHTML\(m\.goal\)/);
  assert.match(script, /escapeHTML\(meta\.priority/);
  assert.match(script, /escapeHTML\(event\.missionGoal/);
});


test("CARLYX keeps local drafts visible alongside server missions", async () => {
  const script = await readFile(join(process.cwd(), "web", "app.js"), "utf8");
  assert.match(script, /readLocalDrafts\(\)\.map\(draft=>\(\{\.\.\.draft,localOnly:true\}\)\)/);
  assert.match(script, /state\.missions=\[\.\.\.localDrafts\.filter\(d=>!serverIds\.has\(d\.id\)\),\.\.\.serverMissions\]/);
  assert.match(script, /state\.missions\.filter\(m=>m\.localOnly\)/);
  assert.match(script, /m\.localOnly\?"Brouillon local"/);
});


test("CARLYX UI mutations reject requests without an Origin header", async () => {
  const server = await readFile(join(process.cwd(), "src", "server.ts"), "utf8");
  assert.match(server, /if \(!origin\) return request\.method === "GET" \|\| request\.method === "HEAD";/);
  assert.match(server, /uiLoginBuckets\.size > 10_000/);
});


test("CARLYX offers a portable JSON export for browser-local drafts", async () => {
  const html = await readFile(join(process.cwd(), "web", "index.html"), "utf8");
  const script = await readFile(join(process.cwd(), "web", "app.js"), "utf8");
  assert.match(html, /id="export-drafts"/);
  assert.match(script, /format:"carlyx-local-drafts",version:1/);
  assert.match(script, /carlyx-brouillons-locaux\.json/);
  assert.match(script, /addEventListener\("click",exportLocalDrafts\)/);
});


test("CARLYX validates and restores portable local draft backups", async () => {
  const html = await readFile(join(process.cwd(), "web", "index.html"), "utf8");
  const script = await readFile(join(process.cwd(), "web", "app.js"), "utf8");
  assert.match(html, /id="import-drafts"/);
  assert.match(html, /id="draft-import-file"/);
  assert.match(script, /async function importLocalDrafts\(file\)/);
  assert.match(script, /file\.size>2\*1024\*1024/);
  assert.match(script, /payload\?\.format!=="carlyx-local-drafts"/);
  assert.match(script, /localStorage\.setItem\(LOCAL_DRAFTS_KEY/);
});

test("CARLYX planner draft endpoint remains available without database persistence", async () => {
  const server = await readFile(join(process.cwd(), "src", "server.ts"), "utf8");
  assert.match(server, /const isPlannerDraft = request\.method === "POST" && pathname === "\/ui\/planner\/draft";/);
  assert.match(server, /if \(!isSafeRead && !isPlannerDraft\)/);
});

test("CARLYX mission workspace exposes an AI planning and clarification loop", async () => {
  const html = await readFile(join(process.cwd(), "web", "index.html"), "utf8");
  const script = await readFile(join(process.cwd(), "web", "app.js"), "utf8");
  assert.match(html, /id="planner-run"/);
  assert.match(html, /id="planner-result"/);
  assert.match(script, /async function requestPlannerDraft\(\)/);
  assert.match(script, /\/ui\/planner\/draft/);
  assert.match(script, /data-planner-answer/);
  assert.match(script, /planner-revise/);
  assert.match(script, /escapeHTML\(s\.description\)/);
});

test("CARLYX UI planner constrains user context and never starts execution", async () => {
  const server = await readFile(join(process.cwd(), "src", "server.ts"), "utf8");
  const start = server.indexOf('app.post<{ Body: { goal: string; context?: Record<string, unknown> } }>("/ui/planner/draft"');
  const end = server.indexOf('app.post<{ Body: { deviceLabel: string } }>', start);
  const route = server.slice(start, end);
  assert.match(route, /additionalProperties: false/);
  assert.match(route, /clarificationAnswers/);
  assert.match(route, /maxLength: 1000/);
  assert.match(route, /executionStarted: false/);
  assert.match(route, /planner_provider_failed/);
});


test("CARLYX exposes a read-only execution control workspace without enabling external actions", async () => {
  const html = await readFile(join(process.cwd(), "web", "index.html"), "utf8");
  const script = await readFile(join(process.cwd(), "web", "app.js"), "utf8");
  assert.match(html, /id="page-execution"/);
  assert.match(html, /Execution Control/i);
  assert.match(html, /Aucune commande ne peut être lancée depuis cet écran/);
  assert.match(html, /Virtual Master/);
  assert.match(script, /execution:"Exécution"/);
});
