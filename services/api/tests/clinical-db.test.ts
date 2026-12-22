import { describe, expect, it, vi } from "vitest";
import {
  extractCreatedTables,
  loadMigrationFiles,
} from "../src/db/migrations.js";
import { chunkText } from "../src/db/retrieval/chunker.js";
import {
  cosineSimilarity,
  DeterministicEmbedder,
  EMBEDDING_DIMENSIONS,
} from "../src/db/retrieval/embedder.js";
import {
  buildPgVectorSearchQuery,
  RetrievalRepository,
} from "../src/db/retrieval/repository.js";
import { withTransaction, type SqlClient } from "../src/db/transactions.js";

describe("PostgreSQL schema migrations", () => {
  it("loads versioned migrations in order with all core clinical and vector tables", () => {
    const migrations = loadMigrationFiles();
    expect(migrations.map((m) => m.name)).toEqual([
      "V1__clinical_core.sql",
      "V2__pgvector_retrieval.sql",
      "V3__auth_accounts.sql",
    ]);

    const combinedSql = migrations.map((m) => m.sql).join("\n");
    const tables = extractCreatedTables(combinedSql);

    const expectedTables = [
      "tenants",
      "departments",
      "staff",
      "providers",
      "patients",
      "provider_schedules",
      "appointments",
      "encounters",
      "diagnoses",
      "prescriptions",
      "lab_orders",
      "lab_results",
      "invoices",
      "patient_consents",
      "audit_logs",
      "llm_request_metadata",
      "knowledge_documents",
      "knowledge_chunks",
      "user_accounts",
      "refresh_tokens",
    ];

    for (const table of expectedTables) {
      expect(tables).toContain(table);
    }

    // Critical integrity, concurrency, and vector constraints
    expect(combinedSql).toContain("CREATE EXTENSION IF NOT EXISTS btree_gist");
    expect(combinedSql).toContain("ex_appointments_no_double_booking");
    expect(combinedSql).toContain("ex_provider_schedule_no_overlap");
    expect(combinedSql).toContain("idx_diagnoses_one_primary_per_encounter");
    expect(combinedSql).toContain("trg_audit_logs_immutable");
    expect(combinedSql).toContain("trg_encounters_signed_immutable");
    expect(combinedSql).toContain("CREATE EXTENSION IF NOT EXISTS vector");
    expect(combinedSql).toContain(`vector(${EMBEDDING_DIMENSIONS})`);
    expect(combinedSql).toContain("vector_cosine_ops");
  });
});

describe("Database transaction boundaries", () => {
  it("rolls back immediately without retrying non-transient constraint errors", async () => {
    const queries: string[] = [];
    const client: SqlClient = {
      query: vi.fn(async (sql: string) => {
        queries.push(sql);
        return { rows: [] };
      }),
    };

    const constraintErr = Object.assign(new Error("Exclusion violation"), {
      code: "23P01",
    });

    await expect(
      withTransaction(client, async () => {
        throw constraintErr;
      })
    ).rejects.toThrow("Exclusion violation");

    expect(queries).toEqual(["BEGIN", "ROLLBACK"]);
  });

  it("retries transient serialization conflict (40001) and commits cleanly", async () => {
    const queries: string[] = [];
    const client: SqlClient = {
      query: vi.fn(async (sql: string) => {
        queries.push(sql);
        return { rows: [] };
      }),
    };

    let attempt = 0;
    const result = await withTransaction(
      client,
      async () => {
        attempt += 1;
        if (attempt === 1) {
          throw Object.assign(new Error("Serialization failure"), {
            code: "40001",
          });
        }
        return "committed";
      },
      { maxRetries: 2, baseBackoffMs: 1 }
    );

    expect(result).toBe("committed");
    expect(queries).toEqual(["BEGIN", "ROLLBACK", "BEGIN", "COMMIT"]);
  });
});

describe("pgvector retrieval, chunking, and isolation", () => {
  it("chunks text deterministically and generates repeatable normalized vectors", async () => {
    const text =
      "Patient attended cardiology follow-up for blood pressure review. Home readings remained stable across two weeks. Medication regimen continues unchanged with repeat laboratory monitoring scheduled next month.";
    const chunks = chunkText(text, { maxChars: 90, overlapChars: 15 });

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunkText("   ")).toEqual([]);

    const embedder = new DeterministicEmbedder("deterministic-v1");
    const vecA = await embedder.embed("cardiology blood pressure follow up");
    const vecB = await embedder.embed("cardiology blood pressure follow up");
    const vecC = await embedder.embed("billing overdue invoice balance");

    expect(vecA).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(vecA).toEqual(vecB);
    expect(cosineSimilarity(vecA, vecB)).toBeCloseTo(1, 5);
    expect(cosineSimilarity(vecA, vecC)).toBeLessThan(0.9);
  });

  it("deduplicates unchanged content and atomically re-indexes on content change", async () => {
    const repo = new RetrievalRepository(
      new DeterministicEmbedder("deterministic-v1")
    );
    const future = "2028-01-01T00:00:00.000Z";

    const first = await repo.ingestOrReindex({
      tenantId: "tenant-a",
      sourceType: "encounter",
      sourceId: "ENC-701",
      title: "Hypertension Visit",
      content: "Blood pressure readings averaged 126/80 mmHg during follow-up.",
      accessScope: "clinical_care",
      allowedRoles: ["doctor", "nurse"],
      retentionUntil: future,
    });
    expect(first.status).toBe("indexed");
    expect(first.document.sourceVersion).toBe(1);

    const same = await repo.ingestOrReindex({
      tenantId: "tenant-a",
      sourceType: "encounter",
      sourceId: "ENC-701",
      title: "Hypertension Visit",
      content: "Blood pressure readings averaged 126/80 mmHg during follow-up.",
      accessScope: "clinical_care",
      allowedRoles: ["doctor", "nurse"],
      retentionUntil: future,
    });
    expect(same.status).toBe("unchanged");
    expect(same.document.sourceVersion).toBe(1);

    const changed = await repo.ingestOrReindex({
      tenantId: "tenant-a",
      sourceType: "encounter",
      sourceId: "ENC-701",
      title: "Hypertension Visit Updated",
      content:
        "Updated blood pressure readings averaged 122/78 mmHg; plan signed.",
      accessScope: "clinical_care",
      allowedRoles: ["doctor", "nurse"],
      retentionUntil: future,
    });
    expect(changed.status).toBe("reindexed");
    expect(changed.document.sourceVersion).toBe(2);

    const results = await repo.search({
      tenantId: "tenant-a",
      callerRole: "doctor",
      queryText: "blood pressure 122/78",
    });
    expect(results).toHaveLength(1);
    expect(results[0].sourceVersion).toBe(2);
    expect(results[0].content).toContain("122/78");
  });

  it("enforces tenant isolation, role authorization, revocation, deletion, and retention filtering", async () => {
    const repo = new RetrievalRepository(
      new DeterministicEmbedder("deterministic-v1")
    );
    const future = "2028-01-01T00:00:00.000Z";
    const past = "2020-01-01T00:00:00.000Z";

    await repo.ingestOrReindex({
      tenantId: "tenant-a",
      sourceType: "encounter",
      sourceId: "ENC-CLIN",
      title: "Active Clinical Encounter",
      content: "Cardiology encounter summary with blood pressure plan.",
      accessScope: "clinical_care",
      allowedRoles: ["doctor", "nurse"],
      retentionUntil: future,
    });

    await repo.ingestOrReindex({
      tenantId: "tenant-a",
      sourceType: "encounter",
      sourceId: "ENC-EXPIRED",
      title: "Expired Encounter",
      content: "Cardiology archive past retention policy.",
      accessScope: "clinical_care",
      allowedRoles: ["doctor"],
      retentionUntil: past,
    });

    await repo.ingestOrReindex({
      tenantId: "tenant-b",
      sourceType: "encounter",
      sourceId: "ENC-OTHER-TENANT",
      title: "Tenant B Clinical Note",
      content: "Separate tenant cardiology encounter summary.",
      accessScope: "clinical_care",
      allowedRoles: ["doctor"],
      retentionUntil: future,
    });

    // Unauthorized role cannot retrieve clinical chunk
    const billingResults = await repo.search({
      tenantId: "tenant-a",
      callerRole: "billing_officer",
      queryText: "cardiology blood pressure",
    });
    expect(billingResults).toEqual([]);

    // Tenant A doctor sees only active non-expired Tenant A encounter
    const doctorResults = await repo.search({
      tenantId: "tenant-a",
      callerRole: "doctor",
      queryText: "cardiology blood pressure",
    });
    expect(doctorResults.map((r) => r.sourceId)).toEqual(["ENC-CLIN"]);

    // Revoking immediately excludes the document
    expect(repo.revokeDocument("tenant-a", "encounter", "ENC-CLIN")).toBe(true);
    const afterRevoke = await repo.search({
      tenantId: "tenant-a",
      callerRole: "doctor",
      queryText: "cardiology blood pressure",
    });
    expect(afterRevoke).toEqual([]);

    // Soft-deleted document is excluded
    expect(
      repo.softDeleteDocument("tenant-b", "encounter", "ENC-OTHER-TENANT")
    ).toBe(true);
    const afterDelete = await repo.search({
      tenantId: "tenant-b",
      callerRole: "doctor",
      queryText: "cardiology encounter",
    });
    expect(afterDelete).toEqual([]);
  });

  it("builds parameterized pgvector SQL enforcing all isolation predicates", () => {
    const query = buildPgVectorSearchQuery({
      tenantId: "11111111-1111-1111-1111-111111111111",
      callerRole: "doctor",
      queryEmbedding: new Array<number>(EMBEDDING_DIMENSIONS).fill(0),
      topK: 5,
      accessScope: "clinical_care",
      sourceType: "encounter",
    });

    expect(query.sql).toContain("d.tenant_id = $2");
    expect(query.sql).toContain("$3 = ANY(d.allowed_roles)");
    expect(query.sql).toContain("d.deleted_at IS NULL");
    expect(query.sql).toContain("d.revoked_at IS NULL");
    expect(query.sql).toContain("d.consent_status <> 'revoked'");
    expect(query.sql).toContain("d.retention_until > now()");
    expect(query.sql).toContain("d.access_scope = $4");
    expect(query.sql).toContain("d.source_type = $5");
    expect(query.values).toHaveLength(6);
  });
});
