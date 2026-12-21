# MediCore Docker Runtime Guide

MediCore ships with multi-stage, non-root container builds and an isolated Docker Compose topology keeping PostgreSQL (`pgvector`), Redis, the background worker, and the Python analytics service on an internal-only network.

## Services and Network Isolation

| Service | Network(s) | Host Port | User |
| --- | --- | --- | --- |
| `web` | `frontend` | `3000` | `nextjs` (non-root) |
| `api` | `frontend`, `backend_internal` | `4000` | `medicore` (non-root) |
| `analytics` | `backend_internal` | None | `analytics` (non-root) |
| `worker` | `backend_internal` | None | `medicore` (non-root) |
| `postgres` (`pgvector/pgvector:pg16`) | `backend_internal` | None | default postgres runtime |
| `redis` (`redis:7-alpine`) | `backend_internal` | None | default redis runtime |

`backend_internal` is declared with `internal: true`, preventing direct external exposure of the database, cache, analytics service, and worker.

## Running Locally

1. Create a local `.env` from `.env.example` and replace all placeholder secrets:

   ```bash
   cp .env.example .env
   ```

2. Validate the Compose file:

   ```bash
   docker compose config
   ```

3. Build and start the full stack:

   ```bash
   docker compose up --build -d
   ```

4. Check container health:

   ```bash
   docker compose ps
   ```

## Deterministic Mock Mode & Safely Disabling AI

No external LLM API key is required for local runs or automated verification:

- **Deterministic mock provider** (default offline mode):

  ```env
  AI_ENABLED=true
  AI_PROVIDER=mock
  AI_MODEL=medicore-mock-v1
  AI_FALLBACK_MODEL=extractive-evidence-v1
  EMBEDDING_PROVIDER=deterministic
  EMBEDDING_MODEL=deterministic-v1
  ```

- **Disable AI completely** (graceful degradation):

  ```env
  AI_ENABLED=false
  NEXT_PUBLIC_AI_ENABLED=false
  ```

  When disabled, `/api/v1/assistant/complete` returns `503 AI_DISABLED`, the analytics retrieval endpoint degrades to verified extractive excerpts (`degraded_fallback`), and the web assistant displays an unavailable notice while all scheduling, clinical, laboratory, billing, and admin workflows remain operational.

## Secret Hygiene

- `.dockerignore` excludes `.env`, `.env.*`, `.git`, `node_modules`, `.venv`, and local database files from all build contexts.
- Never bake API keys, JWT secrets, or private datasets into Dockerfile `ARG`/`ENV` layers.
