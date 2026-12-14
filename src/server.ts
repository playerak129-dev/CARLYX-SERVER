import "dotenv/config";
import Fastify from "fastify";

const app = Fastify({
  logger: {
    level: process.env.LOG_LEVEL ?? "info",
  },
});

app.get("/health", async () => ({
  status: "ok",
  service: "carlyx-core",
  version: "0.1.0",
  timestamp: new Date().toISOString(),
}));

app.get("/", async () => ({
  name: "CARLYX CORE",
  description: "Central mission orchestration server",
  status: "running",
  health: "/health",
}));

const rawPort = process.env.PORT ?? "3000";
if (!/^\\d+$/.test(rawPort)) {
  throw new Error("PORT must contain only digits.");
}

const port = Number(rawPort);
const host = process.env.HOST ?? "0.0.0.0";

if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be a valid TCP port.");
}

try {
  await app.listen({ port, host });
} catch (error) {
  app.log.error(error, "Failed to start CARLYX CORE");
  process.exitCode = 1;
}

let isShuttingDown = false;
const shutdown = async (signal: string) => {
  if (isShuttingDown) return;
  isShuttingDown = true;
  app.log.info({ signal }, "Shutting down CARLYX CORE");

  try {
    await app.close();
  } catch (error) {
    app.log.error(error, "Error during graceful shutdown");
    process.exitCode = 1;
  }
};

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
