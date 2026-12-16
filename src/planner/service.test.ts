import test from "node:test";
import assert from "node:assert/strict";
import { PlannerService } from "./service.js";
const valid = { summary:"Research plan", objective:"Produce a brief", assumptions:[], questions:[], steps:[{id:"s1",title:"Research",description:"Collect sources",risk:"read_only",requiresApproval:false}], readyForApproval:true };
test("planner service validates model output", async () => {
  const service = new PlannerService({ providerId:"fake", async draft(){ return valid; } });
  const result = await service.createDraft({goal:"Prepare a research brief"});
  assert.equal(result.provider,"fake");
  assert.equal(result.draft.steps.length,1);
});
test("planner service rejects invalid provider output", async () => {
  const service = new PlannerService({ providerId:"fake", async draft(){ return { ...valid, steps:[] }; } });
  await assert.rejects(() => service.createDraft({goal:"Prepare a research brief"}));
});
test("planner service rejects empty goals before provider call", async () => {
  let called=false;
  const service = new PlannerService({ providerId:"fake", async draft(){ called=true; return valid; } });
  await assert.rejects(() => service.createDraft({goal:"  "}));
  assert.equal(called,false);
});
