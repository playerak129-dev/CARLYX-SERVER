import test from "node:test";
import assert from "node:assert/strict";
import { FallbackPlannerProvider } from "./fallback-provider.js";
import { validatePlannerDraft, type PlannerInput, type PlannerProvider } from "./contracts.js";

const validDraft = {
  summary: "Prepare a research brief.",
  objective: "Deliver a cited research brief.",
  assumptions: [],
  questions: [],
  steps: [{ id: "research", title: "Research", description: "Collect sources.", risk: "read_only", requiresApproval: false }],
  readyForApproval: true,
};
function provider(providerId: string, output: unknown): PlannerProvider {
  return { providerId, async draft(_input: PlannerInput) { return output; } };
}

test("falls back when primary returns schema-invalid JSON and reports actual provider", async () => {
  const chain = new FallbackPlannerProvider([
    provider("primary", { ...validDraft, unexpected: "field" }),
    provider("fallback", validDraft),
  ], validatePlannerDraft);
  const result = await chain.draftWithMetadata({ goal: "Prepare a research brief." });
  assert.deepEqual(result.output, validDraft);
  assert.equal(result.providerId, "fallback");
  assert.equal(chain.providerId, "fallback-chain");
});

test("falls back when primary provider request fails", async () => {
  const failing: PlannerProvider = {
    providerId: "primary",
    async draft() { throw new Error("HTTP 503"); },
  };
  const chain = new FallbackPlannerProvider([failing, provider("fallback", validDraft)], validatePlannerDraft);
  const result = await chain.draftWithMetadata({ goal: "Prepare a research brief." });
  assert.equal(result.providerId, "fallback");
});

test("fails closed when all providers return invalid drafts", async () => {
  const chain = new FallbackPlannerProvider([
    provider("primary", { ...validDraft, readyForApproval: "yes" }),
    provider("fallback", { ...validDraft, steps: [] }),
  ], validatePlannerDraft);
  await assert.rejects(() => chain.draft({ goal: "Prepare a research brief." }), /All planner providers failed/);
  assert.equal(chain.providerId, "fallback-chain");
});

test("provider attribution is isolated between concurrent planning requests", async () => {
  let releasePrimary: ((value: unknown) => void) | undefined;
  const delayedPrimary: PlannerProvider = {
    providerId: "primary",
    async draft(input) {
      if (input.goal === "delayed request") return await new Promise(resolve => { releasePrimary = resolve; });
      return { ...validDraft, invalid: true };
    },
  };
  const chain = new FallbackPlannerProvider([
    delayedPrimary,
    provider("fallback", validDraft),
  ], validatePlannerDraft);
  const delayed = chain.draftWithMetadata({ goal: "delayed request" });
  const immediate = await chain.draftWithMetadata({ goal: "immediate request" });
  assert.equal(immediate.providerId, "fallback");
  releasePrimary?.(validDraft);
  const delayedResult = await delayed;
  assert.equal(delayedResult.providerId, "primary");
});
