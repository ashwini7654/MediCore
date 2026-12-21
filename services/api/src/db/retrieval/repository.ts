import crypto from "node:crypto";
import type { Role } from "../../core/auth.js";
import type { ConsentStatus } from "../../core/store.js";
import { chunkText, computeContentHash } from "./chunker.js";
import {
  cosineSimilarity,
  toPgVectorLiteral,
  type Embedder,
} from "./embedder.js";

export type SourceType =
  | "encounter"
  | "lab_result"
  | "prescription"
  | "policy"
  | "appointment";

export type AccessScope =
  | "patient_self"
  | "clinical_care"
  | "laboratory"
  | "billing"
  | "operations";

export interface KnowledgeDocument {
  id: string;
  tenantId: string;
  sourceType: SourceType;
  sourceId: string;
  title: string;
  accessScope: AccessScope;
  allowedRoles: Role[];
  contentHash: string;
  sourceVersion: number;
  embeddingVersion: string;
  consentStatus: ConsentStatus;
  retentionUntil: string;
  revokedAt?: string;
  deletedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface KnowledgeChunk {
  id: string;
  tenantId: string;
  documentId: string;
  chunkIndex: number;
  content: string;
  tokenEstimate: number;
  embedding: number[];
  embeddingVersion: string;
  sourceVersion: number;
}

export interface IngestDocumentInput {
  tenantId: string;
  sourceType: SourceType;
  sourceId: string;
  title: string;
  content: string;
  accessScope: AccessScope;
  allowedRoles: Role[];
  retentionUntil: string;
  consentStatus?: ConsentStatus;
}

export interface RetrievalQuery {
  tenantId: string;
  callerRole: Role;
  queryText: string;
  topK?: number;
  accessScope?: AccessScope;
  sourceType?: SourceType;
  nowIso?: string;
}

export interface RetrievalResult {
  documentId: string;
  chunkId: string;
  sourceType: SourceType;
  sourceId: string;
  title: string;
  accessScope: AccessScope;
  embeddingVersion: string;
  sourceVersion: number;
  content: string;
  score: number;
}

export function buildPgVectorSearchQuery(params: {
  tenantId: string;
  callerRole: Role;
  queryEmbedding: number[];
  topK: number;
  accessScope?: AccessScope;
  sourceType?: SourceType;
}): { sql: string; values: unknown[] } {
  const values: unknown[] = [
    toPgVectorLiteral(params.queryEmbedding),
    params.tenantId,
    params.callerRole,
  ];
  const conditions = [
    "d.tenant_id = $2",
    "$3 = ANY(d.allowed_roles)",
    "d.deleted_at IS NULL",
    "d.revoked_at IS NULL",
    "d.consent_status <> 'revoked'",
    "d.retention_until > now()",
  ];

  if (params.accessScope) {
    values.push(params.accessScope);
    conditions.push(`d.access_scope = $${values.length}`);
  }
  if (params.sourceType) {
    values.push(params.sourceType);
    conditions.push(`d.source_type = $${values.length}`);
  }

  values.push(params.topK);
  const limitParam = `$${values.length}`;

  const sql = `
    SELECT
      d.id AS document_id,
      c.id AS chunk_id,
      d.source_type,
      d.source_id,
      d.title,
      d.access_scope,
      c.embedding_version,
      c.source_version,
      c.content,
      1 - (c.embedding <=> $1::vector) AS score
    FROM knowledge_chunks c
    INNER JOIN knowledge_documents d
      ON d.tenant_id = c.tenant_id AND d.id = c.document_id
    WHERE ${conditions.join(" AND ")}
    ORDER BY c.embedding <=> $1::vector ASC
    LIMIT ${limitParam}
  `.trim();

  return { sql, values };
}

/**
 * Tenant- and role-aware retrieval repository with atomic re-indexing,
 * consent revocation, retention enforcement, and soft-delete exclusion.
 */
export class RetrievalRepository {
  private readonly documents = new Map<string, KnowledgeDocument>();
  private readonly chunks = new Map<string, KnowledgeChunk[]>();
  private readonly embedder: Embedder;

  constructor(embedder: Embedder) {
    this.embedder = embedder;
  }

  private key(tenantId: string, sourceType: SourceType, sourceId: string) {
    return `${tenantId}:${sourceType}:${sourceId}`;
  }

  async ingestOrReindex(input: IngestDocumentInput): Promise<{
    document: KnowledgeDocument;
    status: "indexed" | "reindexed" | "unchanged";
    chunkCount: number;
  }> {
    if (input.allowedRoles.length === 0) {
      throw new Error("allowedRoles must contain at least one role.");
    }

    const contentHash = computeContentHash(input.content);
    const mapKey = this.key(input.tenantId, input.sourceType, input.sourceId);
    const existing = this.documents.get(mapKey);

    if (
      existing &&
      existing.contentHash === contentHash &&
      existing.embeddingVersion === this.embedder.version &&
      !existing.deletedAt
    ) {
      return {
        document: existing,
        status: "unchanged",
        chunkCount: (this.chunks.get(existing.id) ?? []).length,
      };
    }

    const rawChunks = chunkText(input.content);
    if (rawChunks.length === 0) {
      throw new Error("Document content must not be empty.");
    }

    // Prepare embeddings before mutating repository state (atomic swap)
    const now = new Date().toISOString();
    const documentId = existing?.id ?? `DOC-${crypto.randomUUID().slice(0, 8)}`;
    const nextVersion = existing ? existing.sourceVersion + 1 : 1;

    const preparedChunks: KnowledgeChunk[] = [];
    for (const chunk of rawChunks) {
      const embedding = await this.embedder.embed(chunk.content);
      preparedChunks.push({
        id: `CHK-${crypto.randomUUID().slice(0, 8)}`,
        tenantId: input.tenantId,
        documentId,
        chunkIndex: chunk.index,
        content: chunk.content,
        tokenEstimate: chunk.tokenEstimate,
        embedding,
        embeddingVersion: this.embedder.version,
        sourceVersion: nextVersion,
      });
    }

    const nextDoc: KnowledgeDocument = {
      id: documentId,
      tenantId: input.tenantId,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      title: input.title,
      accessScope: input.accessScope,
      allowedRoles: [...new Set(input.allowedRoles)],
      contentHash,
      sourceVersion: nextVersion,
      embeddingVersion: this.embedder.version,
      consentStatus: input.consentStatus ?? "granted",
      retentionUntil: input.retentionUntil,
      revokedAt: undefined,
      deletedAt: undefined,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    this.documents.set(mapKey, nextDoc);
    this.chunks.set(documentId, preparedChunks);

    return {
      document: nextDoc,
      status: existing ? "reindexed" : "indexed",
      chunkCount: preparedChunks.length,
    };
  }

  revokeDocument(tenantId: string, sourceType: SourceType, sourceId: string) {
    const doc = this.documents.get(this.key(tenantId, sourceType, sourceId));
    if (!doc) {
      return false;
    }
    const now = new Date().toISOString();
    doc.consentStatus = "revoked";
    doc.revokedAt = now;
    doc.updatedAt = now;
    return true;
  }

  softDeleteDocument(
    tenantId: string,
    sourceType: SourceType,
    sourceId: string
  ) {
    const doc = this.documents.get(this.key(tenantId, sourceType, sourceId));
    if (!doc) {
      return false;
    }
    const now = new Date().toISOString();
    doc.deletedAt = now;
    doc.updatedAt = now;
    return true;
  }

  async search(query: RetrievalQuery): Promise<RetrievalResult[]> {
    const nowMs = Date.parse(query.nowIso ?? new Date().toISOString());
    const topK = Math.min(Math.max(query.topK ?? 5, 1), 20);
    const queryEmbedding = await this.embedder.embed(query.queryText);

    const results: RetrievalResult[] = [];

    for (const doc of this.documents.values()) {
      if (doc.tenantId !== query.tenantId) continue;
      if (!doc.allowedRoles.includes(query.callerRole)) continue;
      if (doc.deletedAt || doc.revokedAt) continue;
      if (doc.consentStatus === "revoked") continue;
      if (Date.parse(doc.retentionUntil) <= nowMs) continue;
      if (query.accessScope && doc.accessScope !== query.accessScope) continue;
      if (query.sourceType && doc.sourceType !== query.sourceType) continue;

      const docChunks = this.chunks.get(doc.id) ?? [];
      for (const chunk of docChunks) {
        results.push({
          documentId: doc.id,
          chunkId: chunk.id,
          sourceType: doc.sourceType,
          sourceId: doc.sourceId,
          title: doc.title,
          accessScope: doc.accessScope,
          embeddingVersion: chunk.embeddingVersion,
          sourceVersion: chunk.sourceVersion,
          content: chunk.content,
          score: Number(cosineSimilarity(queryEmbedding, chunk.embedding).toFixed(4)),
        });
      }
    }

    return results.sort((a, b) => b.score - a.score).slice(0, topK);
  }
}
