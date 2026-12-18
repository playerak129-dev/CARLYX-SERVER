import { timingSafeEqual } from "node:crypto";
import Fastify from "fastify";
import { chromium } from "playwright";
import { assertSafeBrowserUrl, validateBrowserCommand } from "./policy.js";

const workerId = process.env.WORKER_ID;
const token = process.env.WORKER_SHARED_TOKEN;
const allowedHosts = (process.env.ALLOWED_HOSTS ?? "").split(",").map(x => x.trim()).filter(Boolean);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;\nif (!workerId || !UUID.test(workerId) || !token || Buffer.byteLength(token) < 32 || allowedHosts.length === 0) {
  throw new Error("worker_configuration_incomplete");
}

const app = Fastify({ logger: true, bodyLimit: 16 * 1024 });
function authorized(header) {
  if (typeof header !== "string" || !header.startsWith("Bearer ")) return false;
  const supplied = Buffer.from(header.slice(7));
  const expected = Buffer.from(token);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

app.get("/health", async () => ({ status: "ok", workerId, capability: "browser.read" }));

app.post("/internal/execute", async (request, reply) => {
  if (!authorized(request.headers.authorization)) return reply.code(401).send({ error: "unauthorized" });

  const startedAt = new Date().toISOString();
  const started = Date.now();
  let command;
  let browser;
  try {
    command = validateBrowserCommand(request.body, workerId);
    const target = await assertSafeBrowserUrl(command.url, allowedHosts);
    browser = await chromium.launch({ headless: true, args: ["--disable-dev-shm-usage"] });
    const context = await browser.newContext({
      acceptDownloads: false,
      javaScriptEnabled: false,
      serviceWorkers: "block",
      ignoreHTTPSErrors: false,
    });
    const page = await context.newPage();
    page.setDefaultNavigationTimeout(12_000);
    page.setDefaultTimeout(4_000);

    await page.route("**/*", async route => {
      const req = route.request();
      try {
        if (req.method() !== "GET" || req.isNavigationRequest() === false) {
          return await route.abort("blockedbyclient");
        }
        await assertSafeBrowserUrl(req.url(), allowedHosts);
        await route.continue();
      } catch {
        await route.abort("blockedbyclient");
      }
    });

    await page.goto(target.toString(), { waitUntil: "domcontentloaded", timeout: 12_000 });
    const text = await page.locator("body").innerText({ timeout: 4_000 });
    const bounded = Buffer.from(text, "utf8").subarray(0, command.maxTextBytes).toString("utf8");
    const finishedAt = new Date().toISOString();
    const evidence = {
      kind: "text",
      value: bounded,
    };
    const result = {
      protocolVersion: 1,
      commandId: request.body.commandId,
      workerId,
      actionDigest: request.body.actionDigest,
      status: "completed",
      startedAt,
      finishedAt,
      durationMs: Math.min(Date.now() - started, 600_000),
      evidence,
    };
    return reply.code(200).send(result);
  } catch (error) {
    request.log.warn({ code: error instanceof Error ? error.message : "unknown" }, "browser worker command rejected or failed");
    return reply.code(400).send({
      error: "browser_worker_command_failed",
      code: error instanceof Error && /^[a-z0-9_]{1,64}$/.test(error.message) ? error.message : "worker_execution_failed",
    });
  } finally {
    if (browser) await browser.close().catch(() => undefined);
  }
});

const port = Number(process.env.PORT ?? 10000);
await app.listen({ host: "0.0.0.0", port });
