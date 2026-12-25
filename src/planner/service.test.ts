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
test("planner context is bounded and passed as a clean JSON object", async () => {
  let received: unknown;
  const service = new PlannerService({ providerId:"fake", async draft(input){ received=input.context; return valid; } });
  await service.createDraft({goal:"Prepare a research brief",context:{priority:"Haute",answers:["one","two"]}});
  assert.deepEqual(received,{priority:"Haute",answers:["one","two"]});
});
test("planner service rejects oversized context before provider call", async () => {
  let called=false;
  const service = new PlannerService({ providerId:"fake", async draft(){ called=true; return valid; } });
  await assert.rejects(() => service.createDraft({goal:"Prepare a research brief",context:{notes:"x".repeat(3001)}}),/too long/);
  assert.equal(called,false);
});
test("planner service rejects excessive context nesting", async () => {
  const service = new PlannerService({ providerId:"fake", async draft(){ return valid; } });
  await assert.rejects(() => service.createDraft({goal:"Prepare a research brief",context:{a:{b:{c:{d:{e:"deep"}}}}}}),/nesting/);
});
test("planner service rejects context above the serialized byte limit", async () => {
  const service = new PlannerService({ providerId:"fake", async draft(){ return valid; } });
  await assert.rejects(() => service.createDraft({goal:"Prepare a research brief",context:{a:"x".repeat(3000),b:"y".repeat(3000),c:"z".repeat(3000)}}),/8 KB/);
});
