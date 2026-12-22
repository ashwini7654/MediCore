# MediCore

MediCore is a hospital, appointment, and patient care management platform designed for synthetic patient data. It supports role-based clinical workflows, appointment scheduling, encounters, prescriptions, laboratory operations, billing, consent management, audit logging, interoperability, and operational analytics.

## Repository Structure

```text
MediCore/
├── apps/
│   └── web/                # Next.js App Router frontend (TypeScript, Tailwind CSS, TanStack Query)
├── services/
│   ├── api/                # Core REST API (Node.js, Express, TypeScript)
│   └── analytics/          # Clinical analytics & processing service (Python 3, FastAPI, Pydantic, pytest)
├── infra/                  # Containerization, reverse proxy, and deployment configuration
├── docs/                   # Architecture and API documentation
├── .env.example            # Safe environment variable template
└── package.json            # Root workspace scripts
```

## Prerequisites

- Node.js 20 or newer
- npm 10 or newer
- Python 3.11 or newer

## Getting Started

1. **Configure environment variables**

   ```bash
   cp .env.example .env
   ```

   Update `.env` with local development values. Never commit `.env` or real credentials.

2. **Install JavaScript dependencies**

   ```bash
   npm install
   ```

3. **Set up the Python analytics service**

   ```bash
   cd services/analytics
   python -m venv .venv
   # Windows PowerShell
   .venv\Scripts\Activate.ps1
   # macOS / Linux
   # source .venv/bin/activate
   pip install -r requirements-dev.txt
   ```

## Running Locally

Start each service in its own terminal:

- **Web frontend**: `npm run dev:web` (defaults to `http://localhost:3000`)
- **Core API**: `npm run dev:api` (defaults to `http://localhost:4000`)
- **Analytics service**: from `services/analytics` with the virtual environment active, run `uvicorn app.main:app --reload --port 8000` (defaults to `http://localhost:8000`)

### Health Endpoints

- Core API: `GET /health`, `GET /ready`, `GET /api/v1/status`
- Analytics: `GET /health`, `GET /ready`, `GET /api/v1/status`

## Verification

```bash
# Type-check and lint
npm run typecheck
npm run lint

# Build JavaScript workspaces
npm run build

# Run automated tests
npm run test:api
npm run test:web
npm run eval:ai

# Run Playwright E2E smoke tests (requires Chromium: npx playwright install chromium)
npm run test:e2e --workspace=@medicore/web

# Run Python tests (from services/analytics with venv active)
pytest

# Validate Docker Compose configuration
docker compose config --quiet
```

## Runtime Modes & Mocked/Sandboxed Components

- **Core API persistence (`STORE_DRIVER`)**: Defaults to `memory` for fast deterministic tests and local demos. Set `STORE_DRIVER=postgres` with `DATABASE_URL` and `REDIS_URL` to run startup SQL migrations (`V1__clinical_core.sql`, `V2__pgvector_retrieval.sql`), transactional pgvector storage (`PgVectorRetrievalStore`), and live `/ready` dependency checks.
- **Background worker**: `services/api/src/worker.ts` runs BullMQ consumers (`medicore-notifications`, `medicore-knowledge-reindex`) with exponential retries and idempotent job IDs when `REDIS_URL` is set.
- **Frontend live API mode**: Set `NEXT_PUBLIC_USE_LIVE_API=true` to connect `apps/web` queries and forms to the Core API; otherwise offline synthetic demo fixtures are used.
- **Analytics JWT auth**: `services/analytics` verifies HS256 `Authorization: Bearer` tokens using `JWT_ACCESS_SECRET` and disables legacy `x-actor-role` header fallback in `staging`/`production`.
- **Sandboxed externals**: FHIR remote transport, email/SMS delivery, and default LLM provider (`AI_PROVIDER=mock`) are sandboxed/mocked for safe synthetic assessment; configure `AI_PROVIDER=openai_compatible` with server-side credentials for a live model endpoint.

## Data Notice

All development and testing use synthetic data only. Do not store real patient records, credentials, or personal identifiable information in this repository.
