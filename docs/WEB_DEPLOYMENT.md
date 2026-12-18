# CARLYX Web prototype deployment

The public prototype runs as the isolated Render service `carlyx-prototype-web`.

## Required Render environment

The service already has `API_TOKEN`, `PROTOTYPE_ACCESS_KEY`, `NODE_ENV=production`, and `DB_POOL_MAX=3`.

Set `DATABASE_URL` manually in Render because it is a database credential and must not be transferred through automated tool calls:

1. Open the Neon project and select the **dev-carlyx-server** branch. Do not select production.
2. Select database `neondb` and the restricted role `carlyx_app_dev`.
3. Copy the pooled connection string.
4. In Render → `carlyx-prototype-web` → Environment, add `DATABASE_URL` with that connection string.
5. Keep the pooled hostname (the hostname includes `-pooler`). Use TLS certificate verification; if the connection string has `sslmode=require`, change it to `sslmode=verify-full`.
6. Save and deploy. Verify `/health/ready` returns HTTP 200.

The app role has the required SELECT/INSERT/UPDATE permissions on the mission tables in the development branch. The production branch is not used.

## Operator access

The dashboard uses a temporary single-operator key, not multi-user authentication. It is stored in Render as `PROTOTYPE_ACCESS_KEY`, checked only on the server, and exchanged for an eight-hour signed HttpOnly cookie. The browser never receives `API_TOKEN` or `DATABASE_URL`.

Do not place the key in Git, browser storage, URL query parameters, or screenshots.
