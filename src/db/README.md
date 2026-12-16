# Database configuration

CARLYX uses PostgreSQL through the `pg` driver. Configure `DATABASE_URL` as a secret in the deployment environment; never commit it or print it in logs.

- `DATABASE_URL`: Neon PostgreSQL connection string (required to enable database-backed startup).
- `DB_POOL_MAX`: optional pool size, integer 1–20 (default 5).

TLS certificate verification remains enabled. Apply migrations in numeric order to the intended environment before enabling database-backed routes:
- `001_initial_mission_schema.sql`: missions, steps, events, and approvals.
- `002_execution_checkpoints.sql`: durable action checkpoints and recovery state.

The development Neon branch uses the dedicated `carlyx_app_dev` login role. It has read/write access needed by the repository, with DELETE revoked on missions, events, approvals, and execution checkpoints; DELETE remains available only on mission steps because step replacement uses it. Never use the development role or connection string for production. Production migrations are a separate, explicitly reviewed operation.
