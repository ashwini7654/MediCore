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

# Run Python tests (from services/analytics with venv active)
pytest
```

## Data Notice

All development and testing use synthetic data only. Do not store real patient records, credentials, or personal identifiable information in this repository.
