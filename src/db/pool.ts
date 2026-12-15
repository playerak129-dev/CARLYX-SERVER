import { Pool, type PoolConfig } from "pg";

export function createDatabasePool(connectionString = process.env.DATABASE_URL): Pool {
  if (!connectionString) throw new Error("DATABASE_URL is required when database persistence is enabled.");
  let parsed: URL;
  try { parsed = new URL(connectionString); } catch { throw new Error("DATABASE_URL must be a valid PostgreSQL URL."); }
  if (!["postgres:", "postgresql:"].includes(parsed.protocol)) throw new Error("DATABASE_URL must use postgres:// or postgresql://.");
  const config: PoolConfig = {
    connectionString,
    max: Number(process.env.DB_POOL_MAX ?? 5),
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    allowExitOnIdle: false,
    // Neon requires TLS. Reject untrusted certificates; never disable verification.
    ssl: { rejectUnauthorized: true },
  };
  if (!Number.isInteger(config.max) || (config.max ?? 0) < 1 || (config.max ?? 0) > 20) {
    throw new Error("DB_POOL_MAX must be an integer between 1 and 20.");
  }
  return new Pool(config);
}
