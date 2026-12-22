import { describe, expect, it, vi } from "vitest";
import { AuditLog } from "../src/core/audit.js";
import type { PgVectorRetrievalStore } from "../src/db/pgvector-store.js";
import { SandboxNotificationService } from "../src/interop/notifications.js";
import { processNotificationJob, processReindexJob } from "../src/worker.js";

describe("Worker job processors", () => {
  it("processes notification jobs idempotently with audit records", async () => {
    const notifications = new SandboxNotificationService({ baseBackoffMs: 0 });
    const audit = new AuditLog();

    const payload = {
      idempotencyKey: "notif-job-001",
      channel: "email" as const,
      recipient: "patient@medicore.local",
      template: "appointment_reminder" as const,
      referenceId: "APT-501",
      message: "Reminder for upcoming Cardiology visit.",
      actorId: "STF-2001",
      actorRole: "receptionist",
      requestId: "req-job-1",
    };

    const first = await processNotificationJob(payload, notifications, audit);
    const replay = await processNotificationJob(payload, notifications, audit);

    expect(first.replayed).toBe(false);
    expect(replay.replayed).toBe(true);
    expect(replay.record.id).toBe(first.record.id);
    expect(audit.list().length).toBeGreaterThan(0);
  });

  it("rejects malformed job payloads safely", async () => {
    const notifications = new SandboxNotificationService({ baseBackoffMs: 0 });
    const audit = new AuditLog();

    await expect(
      processNotificationJob({ idempotencyKey: "x" }, notifications, audit)
    ).rejects.toThrow();
  });

  it("delegates knowledge reindex jobs to pgvector store when configured", async () => {
    const fakeStore = {
      ingestOrReindex: vi.fn(async () => ({
        documentId: "DOC-1",
        status: "indexed" as const,
        chunkCount: 2,
      })),
    } as unknown as PgVectorRetrievalStore;

    const payload = {
      idempotencyKey: "reindex-job-001",
      tenantId: "tenant-default",
      sourceType: "policy" as const,
      sourceId: "POL-101",
      title: "Check-in policy",
      content: "Verify synthetic patient consent before check-in.",
      accessScope: "operations" as const,
      allowedRoles: ["receptionist", "admin"] as const,
      retentionUntil: "2028-01-01T00:00:00.000Z",
      consentStatus: "granted" as const,
    };

    const result = await processReindexJob(payload, fakeStore);
    expect(result).toEqual({
      documentId: "DOC-1",
      status: "indexed",
      chunkCount: 2,
    });
    expect(fakeStore.ingestOrReindex).toHaveBeenCalledTimes(1);
  });
});
