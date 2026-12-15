import test from "node:test";
import assert from "node:assert/strict";
import { createDatabasePool } from "./pool.js";

test("database pool requires a PostgreSQL URL", () => {
  assert.throws(() => createDatabasePool(undefined), /DATABASE_URL is required/);
  assert.throws(() => createDatabasePool("https://example.com"), /valid PostgreSQL URL/);
  assert.throws(() => createDatabasePool("mysql://user:pass@host/db"), /postgres/);
});

test("database pool accepts a PostgreSQL URL without connecting", async () => {
  const pool = createDatabasePool("postgresql://user:pass@localhost:5432/db");
  assert.equal(pool.options.max, 5);
  await pool.end();
});
