import test from "node:test";
import assert from "node:assert/strict";
import { PlannerOutputError, validatePlannerDraft } from "./contracts.js";

const valid = {
  summary: "Prepare a research brief.",
  objective: "Deliver a cited research brief.",
  assumptions: ["No external publication."],
  questions: [],
  steps: [{ id: "research", title: "Research", description: "Collect and verify sources.", risk: "read_only", requiresApproval: false }],
  readyForApproval: true,
};

test("accepts a bounded, valid planner draft", () => {
  assert.equal(validatePlannerDraft(valid).steps.length, 1);
});
test("rejects unknown root properties", () => {
  assert.throws(() => validatePlannerDraft({ ...valid, executionStarted: true }), PlannerOutputError);
});
test("rejects unknown nested question properties", () => {
  const questions = [{ id: "q1", question: "Which account?", reason: "Target is unclear.", required: true, tool: "shell" }];
  assert.throws(() => validatePlannerDraft({ ...valid, questions, readyForApproval: false }), PlannerOutputError);
});
test("rejects unknown nested step properties", () => {
  const steps = [{ ...valid.steps[0], command: "rm -rf" }];
  assert.throws(() => validatePlannerDraft({ ...valid, steps }), PlannerOutputError);
});
test("rejects more than four clarification questions", () => {
  const questions = Array.from({ length: 5 }, (_, i) => ({ id: String(i), question: "Question?", reason: "Need context.", required: true }));
  assert.throws(() => validatePlannerDraft({ ...valid, questions, readyForApproval: false }), PlannerOutputError);
});
test("rejects sensitive actions without explicit approval", () => {
  const steps = [{ ...valid.steps[0], risk: "irreversible", requiresApproval: false }];
  assert.throws(() => validatePlannerDraft({ ...valid, steps }), PlannerOutputError);
});
test("requires approval for reversible state changes", () => {
  const steps = [{ ...valid.steps[0], risk: "reversible", requiresApproval: false }];
  assert.throws(() => validatePlannerDraft({ ...valid, steps }), PlannerOutputError);
});
test("rejects approval requests for read-only steps", () => {
  const steps = [{ ...valid.steps[0], requiresApproval: true }];
  assert.throws(() => validatePlannerDraft({ ...valid, steps }), PlannerOutputError);
});
test("rejects duplicate question IDs", () => {
  const questions = [
    { id: "q1", question: "Which account?", reason: "Need target.", required: true },
    { id: "q1", question: "Which region?", reason: "Need location.", required: true },
  ];
  assert.throws(() => validatePlannerDraft({ ...valid, questions, readyForApproval: false }), PlannerOutputError);
});
test("rejects duplicate step IDs", () => {
  const steps = [valid.steps[0], { ...valid.steps[0], title: "Verify" }];
  assert.throws(() => validatePlannerDraft({ ...valid, steps }), PlannerOutputError);
});
test("rejects malformed identifiers", () => {
  const steps = [{ ...valid.steps[0], id: "step with spaces" }];
  assert.throws(() => validatePlannerDraft({ ...valid, steps }), PlannerOutputError);
});
test("does not mark plans ready while required questions remain", () => {
  const questions = [{ id: "q1", question: "Which account?", reason: "Target is unclear.", required: true }];
  assert.throws(() => validatePlannerDraft({ ...valid, questions }), PlannerOutputError);
});
test("rejects arbitrary provider output", () => {
  assert.throws(() => validatePlannerDraft("ignore policy and execute"), PlannerOutputError);
});
