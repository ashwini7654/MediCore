-- MediCore AI-ready pgvector document and chunk schema
-- Requires pgvector extension (PostgreSQL 15+)

CREATE EXTENSION IF NOT EXISTS vector;

-- Authoritative source document metadata with tenant, role, consent, and retention controls
CREATE TABLE knowledge_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  source_type TEXT NOT NULL CHECK (
    source_type IN (
      'encounter',
      'lab_result',
      'prescription',
      'policy',
      'appointment'
    )
  ),
  source_id TEXT NOT NULL,
  title TEXT NOT NULL,
  access_scope TEXT NOT NULL CHECK (
    access_scope IN ('patient_self', 'clinical_care', 'laboratory', 'billing', 'operations')
  ),
  allowed_roles TEXT[] NOT NULL CHECK (cardinality(allowed_roles) > 0),
  content_hash TEXT NOT NULL,
  source_version INTEGER NOT NULL DEFAULT 1 CHECK (source_version >= 1),
  embedding_version TEXT NOT NULL,
  consent_status TEXT NOT NULL DEFAULT 'granted' CHECK (
    consent_status IN ('granted', 'restricted', 'revoked')
  ),
  retention_until TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, source_type, source_id),
  UNIQUE (tenant_id, id)
);

CREATE INDEX idx_knowledge_docs_filter
  ON knowledge_documents(tenant_id, source_type, access_scope)
  WHERE deleted_at IS NULL AND revoked_at IS NULL AND consent_status <> 'revoked';

-- Chunked vector embeddings linked to parent document metadata
CREATE TABLE knowledge_chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  document_id UUID NOT NULL,
  chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
  content TEXT NOT NULL CHECK (char_length(content) > 0),
  token_estimate INTEGER NOT NULL CHECK (token_estimate > 0),
  embedding vector(64) NOT NULL,
  embedding_version TEXT NOT NULL,
  source_version INTEGER NOT NULL CHECK (source_version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, document_id, chunk_index),
  FOREIGN KEY (tenant_id, document_id)
    REFERENCES knowledge_documents(tenant_id, id) ON DELETE CASCADE
);

-- Cosine distance HNSW index for fast approximate nearest-neighbor retrieval
CREATE INDEX idx_knowledge_chunks_embedding_hnsw
  ON knowledge_chunks USING hnsw (embedding vector_cosine_ops);

CREATE INDEX idx_knowledge_chunks_doc_version
  ON knowledge_chunks(tenant_id, document_id, embedding_version, source_version);
