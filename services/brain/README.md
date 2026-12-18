# CARLYX BRAIN LAB — Phase 1

This directory contains an isolated Python planning prototype. It is not wired
into Fastify, Render, Neon, Android, the browser worker, or Virtual Master.

## Scope

- Pin Hugging Face `smolagents==1.26.1` and use `ToolCallingAgent` (not `CodeAgent`).
- Define a strict Pydantic plan contract with unknown fields forbidden.
- Keep the agent tool-less in this first proof of concept.
- Provide a deterministic offline mock so tests require no model API or paid quota.
- Reject malformed output and any claim that execution has started.

## Local verification

From this directory:

```bash
python -m pip install -e '.[dev]'
PYTHONPATH=src pytest
```

The tests exercise the contract and deterministic mock. They do not claim to
validate a live model provider or a real smolagents inference cycle. A model
adapter can be exercised only after a provider is explicitly configured.

## Security boundary

The brain receives no database credentials, operator token, Android device token,
shell, filesystem, browser, or side-effecting tools. Its output is a proposal.
CARLYX CORE must independently validate all capabilities, risk, permissions,
approvals, budgets, execution, audit, and verification.

No deployment, paid provider, database migration, production modification, or
live device action is part of this phase.
