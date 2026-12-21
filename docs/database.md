# MediCore Clinical Database Design

MediCore uses PostgreSQL 15+ with `pgcrypto`, `btree_gist`, and `pgvector` for relational integrity, concurrency-safe scheduling, append-only auditing, and tenant/role-aware vector retrieval.

## Migrations

- `services/api/src/db/migrations/V1__clinical_core.sql` — Core entities (`tenants`, `departments`, `staff`, `providers`, `patients`, `provider_schedules`, `appointments`, `encounters`, `diagnoses`, `prescriptions`, `lab_orders`, `lab_results`, `invoices`, `patient_consents`, `audit_logs`, `llm_request_metadata`).
- `services/api/src/db/migrations/V2__pgvector_retrieval.sql` — AI-ready document metadata (`knowledge_documents`) and embedding chunks (`knowledge_chunks`) with HNSW cosine indexing.
- `services/api/src/db/seeds/synthetic_seed.sql` — Idempotent synthetic records for local setup.

## Entity Relationship Diagram

```mermaid
erDiagram
  tenants ||--o{ departments : owns
  tenants ||--o{ staff : employs
  departments ||--o{ staff : assigns
  staff ||--o| providers : qualifies
  tenants ||--o{ patients : registers
  providers ||--o{ provider_schedules : publishes
  patients ||--o{ appointments : books
  providers ||--o{ appointments : conducts
  patients ||--o{ encounters : has
  encounters ||--o{ diagnoses : records
  encounters ||--o{ prescriptions : issues
  patients ||--o{ lab_orders : requires
  lab_orders ||--o| lab_results : produces
  patients ||--o{ invoices : billed
  patients ||--|| patient_consents : governs
  knowledge_documents ||--o{ knowledge_chunks : contains
```

## Key Constraints and Integrity Rules

- **Tenant scoping via composite foreign keys**: Every domain table includes `tenant_id` and references `(tenant_id, id)` on parent entities so cross-tenant links are impossible at the database layer.
- **One primary diagnosis per encounter**: Partial unique index `idx_diagnoses_one_primary_per_encounter`.
- **Consent & encounter immutability**:
  - `trg_encounters_signed_immutable` prevents modifying or deleting signed encounters.
  - `trg_audit_logs_immutable` enforces append-only audit logs.
- **Monetary precision**: `invoices.amount_cents` stores positive `BIGINT` minor units with a 3-letter ISO currency code.
- **Lab result completeness**: Finalized lab values live in `lab_results` with non-null `result_value`, `unit`, and `reference_range`.

## Transaction Boundaries and Concurrency Control

| Operation | Transaction Boundary | Concurrency Mechanism |
| --- | --- | --- |
| Book appointment | Single transaction inserting into `appointments` | `EXCLUDE USING gist (tenant_id WITH =, provider_id WITH =, tstzrange(start_time, end_time, '[)') WITH &&) WHERE (status NOT IN ('cancelled', 'waitlisted'))` + optional `idempotency_key` unique constraint |
| Update appointment status | Single transaction reading and updating row | Optimistic concurrency via `version` increment and validated transition check |
| Sign encounter & attach diagnosis | Single transaction updating `encounters` + inserting `diagnoses` | Trigger locks signed rows against subsequent edits |
| Revoke patient consent | Single transaction updating `patients.consent_status`, `patient_consents`, and `knowledge_documents.consent_status` + `revoked_at` | Immediate exclusion from clinical queries and vector retrieval |
| Re-index document chunks | Single transaction updating document metadata, deleting old chunks, inserting new chunks | Atomic swap prevents mixed embedding versions or stale chunks |
| Audit & LLM metadata writes | Written inside the request flow without raw clinical payloads | Append-only trigger guarantees history cannot be overwritten |

### Retry Policy for Serialization Errors

Transient PostgreSQL serialization (`40001`) and deadlock (`40P01`) errors are retried with bounded exponential backoff inside `withTransaction` (`services/api/src/db/transactions.ts`). Non-transient integrity violations (`23505` unique, `23P01` exclusion, `23503` FK) roll back immediately and surface safe domain conflicts.

## pgvector Retrieval Isolation

Every `knowledge_documents` row carries `tenant_id`, `allowed_roles[]`, `access_scope`, `source_type`, `source_id`, `source_version`, `content_hash`, `embedding_version`, `consent_status`, `retention_until`, `revoked_at`, and `deleted_at`.

All vector similarity queries enforce:

1. `d.tenant_id = $tenantId`
2. `$callerRole = ANY(d.allowed_roles)`
3. `d.deleted_at IS NULL`
4. `d.revoked_at IS NULL`
5. `d.consent_status <> 'revoked'`
6. `d.retention_until > now()`

Optional filters narrow by `access_scope` and `source_type`. When a source document's content hash or embedding version changes, `reindexDocument` atomically replaces its chunks in a transaction.
