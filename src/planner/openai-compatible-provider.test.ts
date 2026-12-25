import test from "node:test";
import assert from "node:assert/strict";
import { OpenAICompatiblePlannerProvider } from "./openai-compatible-provider.js";

const validDraft = {
  summary: "Prepare a research brief.",
  objective: "Deliver a cited research brief.",
  assumptions: [],
  questions: [],
  steps: [{ id: "research", title: "Research", description: "Collect sources.", risk: "read_only", requiresApproval: false }],
  readyForApproval: true,
};
const config = { baseUrl: "https://planner.example/v1", apiKey: "test-token", model: "test-model" };

test("provider parses a bounded OpenAI-compatible JSON response", async () => {
  const originalFetch = globalThis.fetch;
  let redirectMode: RequestRedirect | undefined;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    redirectMode = init?.redirect;
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(validDraft) } }] }), {
      status: 200, headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  try {
    const result = await new OpenAICompatiblePlannerProvider(config).draft({ goal: "Prepare a research brief." });
    assert.deepEqual(result, validDraft);
    assert.equal(redirectMode, "error");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("provider rejects oversized streamed responses before JSON parsing", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(40 * 1024));
      controller.enqueue(new Uint8Array(30 * 1024));
      controller.close();
    },
  }), { status: 200 })) as typeof fetch;
  try {
    await assert.rejects(
      () => new OpenAICompatiblePlannerProvider(config).draft({ goal: "Prepare a research brief." }),
      /64 KB limit/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("provider rejects credentials embedded in the configured URL", () => {
  assert.throws(
    () => new OpenAICompatiblePlannerProvider({ ...config, baseUrl: "https://user:secret@planner.example/v1" }),
    /must not contain credentials/,
  );
});
