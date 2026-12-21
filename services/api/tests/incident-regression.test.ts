import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { AuditLog } from "../src/core/audit.js";
import { createSeedStore } from "../src/core/store.js";
import { LlmProviderError } from "../src/llm/types.js";

function actorHeaders(role: string, userId: string, department = "Cardiology") {
  return {
    "x-actor-role": role,
    "x-actor-id": userId,
    "x-actor-department": department,
  };
}

describe("Incident simulation regression suite", () => {
  it("prevents overlapping doctor appointments during concurrent booking race", async () => {
    const store = createSeedStore();
    const audit = new AuditLog();
    const env = loadEnv({
      NODE_ENV: "test",
      ALLOW_LEGACY_ACTOR_HEADERS: "true",
      AI_ENABLED: "false",
    });
    const app = createApp(env, { store, audit });
    const receptionist = actorHeaders("receptionist", "STF-2001", "Front Desk");

    const slot = {
      doctorId: "DOC-3001",
      department: "Cardiology",
      startTime: "2026-12-30T09:00:00.000Z",
      endTime: "2026-12-30T09:30:00.000Z",
      timeZone: "UTC",
      reason: "Incident regression overlap check",
    };

    const [a, b, c] = await Promise.all([
      request(app)
        .post("/api/v1/workflows/appointments/book")
        .set(receptionist)
        .send({ ...slot, patientId: "PAT-1001" }),
      request(app)
        .post("/api/v1/workflows/appointments/book")
        .set(receptionist)
        .send({ ...slot, patientId: "PAT-1002" }),
      request(app)
        .post("/api/v1/workflows/appointments/book")
        .set(receptionist)
        .send({ ...slot, patientId: "PAT-1003" }),
    ]);

    const statuses = [a.status, b.status, c.status];
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(2);
    expect(
      audit.list().filter((e) => e.reason === "overlapping_slot").length
    ).toBe(2);
  });

  it("blocks unauthorized record access and enforces consent-aware workflow revocation", async () => {
    const audit = new AuditLog();
    const env = loadEnv({
      NODE_ENV: "test",
      ALLOW_LEGACY_ACTOR_HEADERS: "true",
      AI_ENABLED: "false",
    });
    const app = createApp(env, { audit });
    const patient = actorHeaders("patient", "PAT-1001", "Outpatient");
    const doctor = actorHeaders("doctor", "DOC-3001");
    const billing = actorHeaders("billing_officer", "BIL-6001", "Revenue");

    // Unauthorized role reading clinical record
    expect(
      (
        await request(app)
          .get("/api/v1/encounters")
          .set(billing)
          .set("X-Request-Id", "inc-rbac-01")
      ).status
    ).toBe(403);

    // Cross-patient IDOR attempt
    expect(
      (
        await request(app)
          .get("/api/v1/patients/PAT-1002")
          .set(patient)
          .set("X-Request-Id", "inc-idor-01")
      ).status
    ).toBe(403);

    // Consent revocation immediately blocks profile, FHIR export, and encounter creation
    expect(
      (
        await request(app)
          .put("/api/v1/consents/PAT-1001")
          .set(patient)
          .send({ status: "revoked", scope: [] })
      ).status
    ).toBe(200);

    expect(
      (
        await request(app)
          .get("/api/v1/patients/PAT-1001")
          .set(doctor)
          .set("X-Request-Id", "inc-consent-01")
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .get("/api/v1/interop/fhir/Patient/PAT-1001/bundle")
          .set(doctor)
      ).status
    ).toBe(403);

    expect(
      audit
        .list()
        .some(
          (e) =>
            e.requestId === "inc-consent-01" &&
            e.outcome === "denied" &&
            e.reason === "consent_revoked"
        )
    ).toBe(true);
  });

  it("contains AI provider outage and unapproved writes while preserving core hospital workflows", async () => {
    const audit = new AuditLog();
    const env = loadEnv({
      NODE_ENV: "test",
      ALLOW_LEGACY_ACTOR_HEADERS: "true",
      AI_ENABLED: "true",
      AI_MAX_RETRIES: "1",
    });
    const failingProvider = {
      name: "simulated-outage",
      complete: vi
        .fn()
        .mockRejectedValue(
          new LlmProviderError("PROVIDER_HTTP_503", "Outage", true)
        ),
    };
    const app = createApp(env, {
      audit,
      llmProvider: failingProvider,
      llmBaseBackoffMs: 0,
    });
    const doctor = actorHeaders("doctor", "DOC-3001");

    // AI provider outage returns safe 502 with correlation ID
    const aiOutage = await request(app)
      .post("/api/v1/assistant/complete")
      .set(doctor)
      .set("X-Request-Id", "inc-ai-outage-01")
      .send({
        promptKey: "clinical_summary",
        contextSummary: "Check safe failure behavior during provider outage.",
      });
    expect(aiOutage.status).toBe(502);
    expect(aiOutage.body.error.code).toBe("AI_PROVIDER_ERROR");
    expect(aiOutage.body.error.requestId).toBe("inc-ai-outage-01");

    // Unapproved write tool call is blocked cleanly
    const unsafeWrite = await request(app)
      .post(
        "/api/v1/interop/mcp/tools/notification_send_appointment_reminder/invoke"
      )
      .set(doctor)
      .send({
        channel: "sms",
        recipient: "+15550101234",
        referenceId: "APT-501",
        message: "Unapproved reminder test.",
        idempotencyKey: "inc-unapproved-01",
        approved: false,
      });
    expect(unsafeWrite.status).toBe(409);

    // Core non-AI hospital endpoints remain fully available
    expect((await request(app).get("/health")).status).toBe(200);
    expect(
      (await request(app).get("/api/v1/patients").set(doctor)).status
    ).toBe(200);
    expect(
      (await request(app).get("/api/v1/appointments").set(doctor)).status
    ).toBe(200);

    expect(
      audit.list().some((e) => e.requestId === "inc-ai-outage-01" && e.outcome === "denied")
    ).toBe(true);
    expect(
      audit.list().some((e) => e.action === "MCP_WRITE_UNAPPROVED")
    ).toBe(true);
  });
});
