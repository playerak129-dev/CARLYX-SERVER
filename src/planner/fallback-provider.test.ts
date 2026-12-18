import test from "node:test";
import assert from "node:assert/strict";
import { FallbackPlannerProvider } from "./fallback-provider.js";

const input = { goal: "Prepare a research brief" };
test("fallback provider uses the first provider when it succeeds", async () => {
  let fallbackCalled = false;
  const provider = new FallbackPlannerProvider([
    { providerId: "primary", async draft(){ return { ok: true }; } },
    { providerId: "fallback", async draft(){ fallbackCalled = true; return {}; } },
  ]);
  assert.deepEqual(await provider.draft(input), { ok: true });
  assert.equal(fallbackCalled, false);
});
test("fallback provider tries the next provider after a failure", async () => {
  const provider = new FallbackPlannerProvider([
    { providerId: "primary", async draft(){ throw new Error("HTTP 403"); } },
    { providerId: "gemini", async draft(){ return { provider: "gemini" }; } },
  ]);
  assert.deepEqual(await provider.draft(input), { provider: "gemini" });
});
test("fallback provider reports failure only after all providers fail", async () => {
  const provider = new FallbackPlannerProvider([
    { providerId: "primary", async draft(){ throw new Error("HTTP 403"); } },
    { providerId: "fallback", async draft(){ throw new Error("HTTP 429"); } },
  ]);
  await assert.rejects(() => provider.draft(input), /All planner providers failed.*HTTP 403.*HTTP 429/);
});
