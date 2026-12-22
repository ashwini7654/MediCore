import type pg from "pg";
import { chunkText, computeContentHash } from "./retrieval/chunker.js";
import { toPgVectorLiteral, type Embedder } from "./retrieval/embedder.js";
import {
  buildPgVectorSearchQuery,
  type IngestDocumentInput,
  type RetrievalQuery,
  type RetrievalResult,
  type SourceType,
} from "./retrieval/repository.js";

/**
 * PostgreSQL + pgvector-backed retrieval store using transactional re-indexing
 * and server-side tenant, role, consent, retention, and soft-delete filtering.
 */
export class PgVectorRetrievalStore {
  private readonly pool: pg.Pool;
  private readonly embedder: Embedder;

  constructor(pool: pg.Pool, embedder: Embedder) {
    this.pool = pool;
    this.embedder = embedder;
  }

  async ingestOrReindex(input: IngestDocumentInput): Promise<{
    documentId: string;
    status: "indexed" | "reindexed" | "unchanged";
    chunkCount: number;
  }> {
    if (input.allowedRoles.length === 0) {
      throw new Error("allowedRoles must contain at least one role.");
    }

    const contentHash = computeContentHash(input.content);
    const rawChunks = chunkText(input.content);
    if (rawChunks.length === 0) {
      throw new Error("Document content must not be empty.");
    }

    const embeddings = await Promise.all(
      rawChunks.map((chunk) => this.embedder.embed(chunk.content))
    );

    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");

      const existingRes = await client.query<{
        id: string;
        content_hash: string;
        embedding_version: string;
        source_version: number;
        deleted_at: string | null;
      }>(
        `SELECT id, content_hash, embedding_version, source_version, deleted_at
         FROM knowledge_documents
         WHERE tenant_id = $1 AND source_type = $2 AND source_id = $3
         FOR UPDATE`,
        [input.tenantId, input.sourceType, input.sourceId]
      );

      const existing = existingRes.rows[0];
      if (
        existing &&
        existing.content_hash === contentHash &&
        existing.embedding_version === this.embedder.version &&
        !existing.deleted_at
      ) {
        const countRes = await client.query<{ count: string }>(
          "SELECT COUNT(*)::text AS count FROM knowledge_chunks WHERE tenant_id = $1 AND document_id = $2",
          [input.tenantId, existing.id]
        );
        await client.query("COMMIT");
        return {
          documentId: existing.id,
          status: "unchanged",
          chunkCount: Number(countRes.rows[0]?.count ?? 0),
        };
      }

      const nextVersion = existing ? existing.source_version + 1 : 1;
      const upsertRes = await client.query<{ id: string }>(
        `INSERT INTO knowledge_documents (
          tenant_id, source_type, source_id, title, access_scope, allowed_roles,
          content_hash, source_version, embedding_version, consent_status, retention_until,
          revoked_at, deleted_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,NULL,NULL)
        ON CONFLICT (tenant_id, source_type, source_id)
        DO UPDATE SET
          title = EXCLUDED.title,
          access_scope = EXCLUDED.access_scope,
          allowed_roles = EXCLUDED.allowed_roles,
          content_hash = EXCLUDED.content_hash,
          source_version = EXCLUDED.source_version,
          embedding_version = EXCLUDED.embedding_version,
          consent_status = EXCLUDED.consent_status,
          retention_until = EXCLUDED.retention_until,
          revoked_at = NULL,
          deleted_at = NULL,
          updated_at = now()
        RETURNING id`,
        [
          input.tenantId,
          input.sourceType,
          input.sourceId,
          input.title,
          input.accessScope,
          [...new Set(input.allowedRoles)],
          contentHash,
          nextVersion,
          this.embedder.version,
          input.consentStatus ?? "granted",
          input.retentionUntil,
        ]
      );

      const documentId = upsertRes.rows[0].id;
      await client.query(
        "DELETE FROM knowledge_chunks WHERE tenant_id = $1 AND document_id = $2",
        [input.tenantId, documentId]
      );

      for (let i = 0; i < rawChunks.length; i += 1) {
        const chunk = rawChunks[i];
        await client.query(
          `INSERT INTO knowledge_chunks (
            tenant_id, document_id, chunk_index, content, token_estimate,
            embedding, embedding_version, source_version
          ) VALUES ($1,$2,$3,$4,$5,$6::vector,$7,$8)`,
          [
            input.tenantId,
            documentId,
            chunk.index,
            chunk.content,
            chunk.tokenEstimate,
            toPgVectorLiteral(embeddings[i]),
            this.embedder.version,
            nextVersion,
          ]
        );
      }

      await client.query("COMMIT");
      return {
        documentId,
        status: existing ? "reindexed" : "indexed",
        chunkCount: rawChunks.length,
      };
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async revokeDocument(
    tenantId: string,
    sourceType: SourceType,
    sourceId: string
  ): Promise<boolean> {
    const res = await this.pool.query(
      `UPDATE knowledge_documents
       SET consent_status = 'revoked', revoked_at = now(), updated_at = now()
       WHERE tenant_id = $1 AND source_type = $2 AND source_id = $3`,
      [tenantId, sourceType, sourceId]
    );
    return (res.rowCount ?? 0) > 0;
  }

  async search(query: RetrievalQuery): Promise<RetrievalResult[]> {
    const topK = Math.min(Math.max(query.topK ?? 5, 1), 20);
    const queryEmbedding = await this.embedder.embed(query.queryText);
    const built = buildPgVectorSearchQuery({
      tenantId: query.tenantId,
      callerRole: query.callerRole,
      queryEmbedding,
      topK,
      accessScope: query.accessScope,
      sourceType: query.sourceType,
    });

    const res = await this.pool.query<{
      document_id: string;
      chunk_id: string;
      source_type: SourceType;
      source_id: string;
      title: string;
      access_scope: RetrievalResult["accessScope"];
      embedding_version: string;
      source_version: number;
      content: string;
      score: number;
    }>(built.sql, built.values);

    return res.rows.map((row) => ({
      documentId: row.document_id,
      chunkId: row.chunk_id,
      sourceType: row.source_type,
      sourceId: row.source_id,
      title: row.title,
      accessScope: row.access_scope,
      embeddingVersion: row.embedding_version,
      sourceVersion: row.source_version,
      content: row.content,
      score: Number(Number(row.score).toFixed(4)),
    }));
  }
}
