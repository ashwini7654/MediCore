# MediCore AI, Agent, and System Architecture

## System Architecture Diagram

```mermaid
flowchart LR
  User["Browser User (7 Roles)"] --> Web["apps/web (Next.js App Router)"]
  Web -->|"JWT + X-Request-Id"| Api["services/api (Express REST + LLM + MCP)"]
  Api --> Pg[("PostgreSQL 16 + pgvector")]
  Api --> Redis[("Redis 7")]
  Api --> Worker["Background Worker (dist/worker.js)"]
  Api --> Analytics["services/analytics (FastAPI Metrics + Retrieval)"]
  Analytics --> Pg
```

## Clinical Database ER Diagram

```mermaid
erDiagram
  tenants ||--o{ departments : owns
  tenants ||--o{ staff : employs
  departments ||--o{ staff : assigns
  staff ||--o| providers : qualifies
  tenants ||--o{ patients : registers
  providers ||--o{ appointments : conducts
  patients ||--o{ appointments : books
  patients ||--o{ encounters : has
  encounters ||--o{ diagnoses : records
  encounters ||--o{ prescriptions : issues
  patients ||--o{ lab_orders : orders
  lab_orders ||--o| lab_results : produces
  patients ||--o{ invoices : billed
  patients ||--|| patient_consents : governs
  knowledge_documents ||--o{ knowledge_chunks : contains
```

## End-to-End AI & Agent Request Sequence

```mermaid
sequenceDiagram
  actor User
  participant API as Core API / Guardrails
  participant Ret as Retrieval Service (pgvector)
  participant Graph as CareWorkflowGraph
  participant Tool as MCP Tool Adapter
  participant Audit as Immutable Audit Log

  User->>API: Request (JWT + X-Request-Id)
  API->>API: Verify RBAC, consent, rate limit, prompt-injection check
  API->>Ret: Retrieve authorized chunks (tenant + role + non-revoked)
  Ret-->>API: Verified evidence + confidence metadata
  API->>Graph: Plan bounded steps & persist checkpoint
  Graph->>Tool: Invoke read tool (strict JSON schema + timeout)
  Tool-->>Graph: Schema-validated output
  Graph-->>User: Pause at await_approval for consequential write
  User->>API: Explicit human approval + rationale
  API->>Tool: Execute idempotent write tool
  Tool->>Audit: Record proposer, approver, and correlation ID
  API-->>User: Final response with verified citations & disclaimer
```

## Versioned Artifacts & Tool Contracts

- **Prompt templates**: `ai/prompts/` (`clinical_summary@1.0.0`, `clinical_summary@1.1.0`, `appointment_brief@1.0.0`, `billing_overview@1.0.0`).
- **Tool schemas (machine-readable JSON Schema)**: [tool-schemas.v1.0.0.json](../ai/tools/tool-schemas.v1.0.0.json), strictly separating `read` tools (`fhir_read_patient_bundle`) from approval-gated `write` tools (`notification_send_appointment_reminder`, `notification_cancel_reminder`).
- **Agent graph config**: [care-booking-workflow.v1.0.0.json](../ai/agents/care-booking-workflow.v1.0.0.json).
- **Environment matrix**: [environments.json](../ai/config/environments.json) separates model/provider/feature-flag settings from credentials.

## Grounding, Retention, Human Approval, and Limitations

- **Grounding & citations**: Generated summaries are explicitly separated from `verified_evidence` records; missing or revoked records are excluded prior to generation.
- **Data retention**: `knowledge_documents.retention_until` automatically excludes expired content from retrieval queries.
- **Human-in-the-loop approvals**: Consequential actions (`cancel_appointment`, `void_invoice`, `revoke_consent`, `sign_encounter`, outbound notifications) require explicit human sign-off by an authorized role and emit immutable audit events.
- **Known limitations**: Local/offline tests use deterministic mock providers and hashed 64-dimensional embeddings (`deterministic-v1`). Production semantic recall and live generation require external model credentials injected via environment secrets.
