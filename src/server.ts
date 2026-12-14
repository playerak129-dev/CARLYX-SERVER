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
  status: "operational",
  health: "/health",
}));

const port = Number.parseInt(process.env.PORT ?? "3000", 10);
const host = process.env.HOST ?? "0.0.0.0";

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be a valid TCP port.");
}

try {
  await app.listen({ port, host });
} catch (error) {
  app.log.error(error, "Failed to start CARLYX CORE");
  process.exit(1);
}

const shutdown = async (signal: string) => {
  app.log.info({ signal }, "Shutting down CARLYX CORE");
  await app.close();
  process.exit(0);
};

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));