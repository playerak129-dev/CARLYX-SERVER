# CARLYX CORE SERVER

Central backend for CARLYX AI VM. The server is designed to remain independent from any Android virtualization provider.

## Initial stack

- Node.js 20+
- TypeScript
- Fastify
- PostgreSQL (planned; Neon-compatible)

## Local development

1. Install Node.js 20 or newer.
2. Install dependencies:

   ```bash
   npm install
   ```

3. Copy `.env.example` to `.env` and adjust values if needed.
4. Start the development server:

   ```bash
   npm run dev
   ```

5. Check the service:

   - `GET /`
   - `GET /health`

## Build and checks

```bash
npm run typecheck
npm run build
npm test
npm start
```

## Implemented foundation

- Fastify bootstrap with strict TCP port validation and graceful shutdown.
- Typed mission and mission-step domain contracts.
- Explicit mission lifecycle states.
- Deterministic transition guard, including approval checks before protected execution.
- Unit tests for allowed and denied lifecycle transitions.

The mission domain is currently a foundation only. It is not yet connected to HTTP routes or persistent storage. No mission data survives a server restart at this stage.

## Architecture principles

- The server owns mission state and authorization.
- AI models propose plans and actions; deterministic server policies authorize them.
- Sensitive or irreversible actions require explicit user approval.
- Every mission will have persistent state, checkpoints, audit events, and verifiable outcomes.
- Android agents connect through authenticated APIs; the server does not assume undocumented Virtual Master APIs.

## Planned modules

1. Core API and configuration
2. Mission lifecycle and orchestration
3. Policy and approval engine
4. Persistent storage and recovery
5. Provider-neutral AI adapter
6. Android agent gateway
7. Observability and control center

## Security

Never commit credentials, API keys, database URLs, or production secrets. Use environment variables and the hosting provider's secret manager.
