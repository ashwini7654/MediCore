# MediCore Architecture Overview

MediCore uses a modular monorepo layout with clear service boundaries:

- **`apps/web`** — User interface built with Next.js App Router, TypeScript, Tailwind CSS, and TanStack Query. Renders role-specific views backed strictly by server-side authorization.
- **`services/api`** — Primary business API built with Node.js, Express, and TypeScript. Owns core clinical and operational workflows, validation, authorization, audit hooks, and request correlation IDs.
- **`services/analytics`** — Domain processing and analytics service built with Python 3, FastAPI, and Pydantic. Provides data validation pipelines, utilization reporting, and operational metrics.
- **`infra/`** — Container, networking, reverse-proxy, and deployment assets.
- **`docs/`** — Architecture diagrams, API contracts, and operational guides.

## Design Principles

- Server-side validation and least-privilege authorization across all endpoints.
- Consistent request correlation via `X-Request-Id` headers.
- Explicit `/health` (liveness) and `/ready` (readiness) endpoints on backend services.
- Safe configuration management using `.env.example` placeholders with secrets excluded from version control.
- Synthetic data only across all environments.
