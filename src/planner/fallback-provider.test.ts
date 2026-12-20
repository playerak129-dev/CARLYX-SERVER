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

test("falls back when primary returns schema-invalid JSON", async () => {
  const chain = new FallbackPlannerProvider([
    provider("primary", { ...validDraft, unexpected: "field" }),
    provider("fallback", validDraft),
  ], validatePlannerDraft);
  const result = await chain.draft({ goal: "Prepare a research brief." });
  assert.deepEqual(result, validDraft);
  assert.equal(chain.providerId, "fallback");
});

test("falls back when primary provider request fails", async () => {
  const failing: PlannerProvider = {
    providerId: "primary",
    async draft() { throw new Error("HTTP 503"); },
  };
  const chain = new FallbackPlannerProvider([failing, provider("fallback", validDraft)], validatePlannerDraft);
  await chain.draft({ goal: "Prepare a research brief." });
  assert.equal(chain.providerId, "fallback");
});

test("fails closed when all providers return invalid drafts", async () => {
  const chain = new FallbackPlannerProvider([
    provider("primary", { ...validDraft, readyForApproval: "yes" }),
    provider("fallback", { ...validDraft, steps: [] }),
  ], validatePlannerDraft);
  await assert.rejects(() => chain.draft({ goal: "Prepare a research brief." }), /All planner providers failed/);
  assert.equal(chain.providerId, "fallback-chain");
});
