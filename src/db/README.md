# Database configuration

CARLYX uses PostgreSQL through the `pg` driver. Configure `DATABASE_URL` as a secret in the deployment environment; never commit it or print it in logs.

- `DATABASE_URL`: Neon PostgreSQL connection string (required to enable database-backed startup).
- `DB_POOL_MAX`: optional pool size, integer 1–20 (default 5).

TLS certificate verification remains enabled. The migration in `db/migrations/001_initial_mission_schema.sql` must be applied to the intended environment before enabling database-backed routes. Production migrations are a separate, explicitly reviewed operation.
