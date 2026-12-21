import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { AuditLog } from "../src/core/audit.js";
import { FhirExchangeClient } from "../src/interop/fhir.js";
import { SandboxNotificationService } from "../src/interop/notifications.js";

function actorHeaders(role: string, userId: string, department = "Cardiology") {
  return {
    "x-actor-role": role,
    "x-actor-id": userId,
    "x-actor-department": department,
  };
}

function makeApp(options?: {
  fhirClient?: FhirExchangeClient;
  notifications?: SandboxNotificationService;
}) {
  const audit = new AuditLog();
  const env = loadEnv({
    NODE_ENV: "test",
    ALLOW_LEGACY_ACTOR_HEADERS: "true",
    AI_ENABLED: "false",
  });
  return {
    app: createApp(env, { audit, ...options }),
    audit,
  };
}

describe("FHIR interoperability exchange", () => {
  it("exports schema-valid Patient/Appointment/Encounter/Observation bundle with consent checks", async () => {
    const { app } = makeApp();
    const doctor = actorHeaders("doctor", "DOC-3001");
    const patient = actorHeaders("patient", "PAT-1001", "Outpatient");

    const okRes = await request(app)
      .get("/api/v1/interop/fhir/Patient/PAT-1001/bundle")
      .set(doctor);
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.resourceType).toBe("Bundle");
    const types = new Set(
      okRes.body.data.entry.map(
        (e: { resource: { resourceType: string } }) => e.resource.resourceType
      )
    );
    expect(types.has("Patient")).toBe(true);
    expect(types.has("Appointment")).toBe(true);
    expect(types.has("Encounter")).toBe(true);
    expect(types.has("Observation")).toBe(true);

    // Revoked consent blocks doctor export
    const revokedRes = await request(app)
      .get("/api/v1/interop/fhir/Patient/PAT-1004/bundle")
      .set(doctor);
    expect(revokedRes.status).toBe(403);

    // Cross-patient export denied
    const crossRes = await request(app)
      .get("/api/v1/interop/fhir/Patient/PAT-1002/bundle")
      .set(patient);
    expect(crossRes.status).toBe(403);
  });

  it("validates incoming FHIR payloads, retries transient failures, and enforces idempotency", async () => {
    const transport = vi
      .fn()
      .mockRejectedValueOnce(new Error("Temporary FHIR outage"))
      .mockResolvedValueOnce({ remoteId: "FHIR-OBS-EXT-1" });

    const fhirClient = new FhirExchangeClient({
      transport,
      baseBackoffMs: 1,
    });
    const { app } = makeApp({ fhirClient });
    const doctor = actorHeaders("doctor", "DOC-3001");

    const invalidRes = await request(app)
      .post("/api/v1/interop/fhir/resources")
      .set(doctor)
      .send({ resourceType: "UnsupportedResource", id: "bad" });
    expect(invalidRes.status).toBe(400);
    expect(invalidRes.body.error.code).toBe("FHIR_VALIDATION_ERROR");

    const validObservation = {
      resourceType: "Observation",
      id: "OBS-EXT-1",
      status: "final",
      code: { text: "HbA1c" },
      subject: { reference: "Patient/PAT-1001" },
      valueQuantity: { value: 5.4, unit: "%" },
    };

    const firstImport = await request(app)
      .post("/api/v1/interop/fhir/resources")
      .set(doctor)
      .set("Idempotency-Key", "fhir-import-obs-1")
      .send(validObservation);
    expect(firstImport.status).toBe(201);
    expect(firstImport.body.data.record.attempts).toBe(2);
    expect(firstImport.body.data.replayed).toBe(false);

    const replayImport = await request(app)
      .post("/api/v1/interop/fhir/resources")
      .set(doctor)
      .set("Idempotency-Key", "fhir-import-obs-1")
      .send(validObservation);
    expect(replayImport.status).toBe(200);
    expect(replayImport.body.data.replayed).toBe(true);
    expect(transport).toHaveBeenCalledTimes(2);
  });
});

describe("Sandbox email/SMS notifications", () => {
  it("retries transient send errors, masks recipients, supports idempotency and cancellation", async () => {
    const sender = vi
      .fn()
      .mockRejectedValueOnce(new Error("SMTP busy"))
      .mockResolvedValueOnce({ providerMessageId: "SBX-MSG-1" });

    const notifications = new SandboxNotificationService({
      transport: sender,
      baseBackoffMs: 1,
      maxRetries: 2,
    });
    const { app } = makeApp({ notifications });
    const receptionist = actorHeaders("receptionist", "STF-2001", "Front Desk");

    const badEmail = await request(app)
      .post("/api/v1/interop/notifications")
      .set(receptionist)
      .send({
        channel: "email",
        recipient: "not-an-email",
        template: "appointment_reminder",
        referenceId: "APT-501",
        message: "Reminder for upcoming visit.",
        idempotencyKey: "notif-bad-01",
      });
    expect(badEmail.status).toBe(400);

    const sentRes = await request(app)
      .post("/api/v1/interop/notifications")
      .set(receptionist)
      .send({
        channel: "email",
        recipient: "aarav.nair@medicore.local",
        template: "appointment_reminder",
        referenceId: "APT-501",
        message: "Your appointment is scheduled tomorrow.",
        idempotencyKey: "notif-ok-01",
      });
    expect(sentRes.status).toBe(201);
    expect(sentRes.body.data.record.status).toBe("sent");
    expect(sentRes.body.data.record.attempts).toBe(2);
    expect(sentRes.body.data.record.recipientMasked).toContain("***");
    expect(JSON.stringify(sentRes.body)).not.toContain(
      "aarav.nair@medicore.local"
    );

    const notifId = sentRes.body.data.record.id as string;
    const cancelRes = await request(app)
      .post(`/api/v1/interop/notifications/${notifId}/cancel`)
      .set(receptionist);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.status).toBe("cancelled");
  });

  it("returns safe 502 error when notification delivery exhausts retries", async () => {
    const notifications = new SandboxNotificationService({
      transport: vi.fn().mockRejectedValue(new Error("Downstream outage")),
      baseBackoffMs: 1,
      maxRetries: 1,
    });
    const { app } = makeApp({ notifications });
    const receptionist = actorHeaders("receptionist", "STF-2001", "Front Desk");

    const failRes = await request(app)
      .post("/api/v1/interop/notifications")
      .set(receptionist)
      .send({
        channel: "sms",
        recipient: "+15550101234",
        template: "appointment_reminder",
        referenceId: "APT-502",
        message: "Appointment reminder.",
        idempotencyKey: "notif-fail-01",
      });
    expect(failRes.status).toBe(502);
    expect(failRes.body.error.code).toBe("NOTIFICATION_DELIVERY_ERROR");
  });
});

describe("MCP-compatible tool adapter", () => {
  it("lists scoped tools, blocks unauthorized roles and unsafe arguments, and enforces write approval with compensation", async () => {
    const { app, audit } = makeApp();
    const billing = actorHeaders("billing_officer", "BIL-6001", "Revenue");
    const doctor = actorHeaders("doctor", "DOC-3001");

    const billingTools = await request(app)
      .get("/api/v1/interop/mcp/tools")
      .set(billing);
    expect(billingTools.status).toBe(200);
    expect(billingTools.body.data).toEqual([]);

    // Unauthorized role cannot invoke FHIR read tool
    const deniedRead = await request(app)
      .post("/api/v1/interop/mcp/tools/fhir_read_patient_bundle/invoke")
      .set(billing)
      .send({ patientId: "PAT-1001" });
    expect(deniedRead.status).toBe(403);

    // Unsafe SQL/URL injection blocked
    const unsafeArg = await request(app)
      .post("/api/v1/interop/mcp/tools/fhir_read_patient_bundle/invoke")
      .set(doctor)
      .send({ patientId: "PAT-1001; DROP TABLE patients" });
    expect(unsafeArg.status).toBe(400);
    expect(unsafeArg.body.error.code).toBe("UNSAFE_TOOL_ARGUMENT");

    // Authorized read tool returns schema-validated FHIR Bundle
    const readRes = await request(app)
      .post("/api/v1/interop/mcp/tools/fhir_read_patient_bundle/invoke")
      .set(doctor)
      .send({ patientId: "PAT-1001" });
    expect(readRes.status).toBe(200);
    expect(readRes.body.data.mode).toBe("read");
    expect(readRes.body.data.output.resourceType).toBe("Bundle");

    // Write tool without explicit approval rejected with 409
    const unapprovedWrite = await request(app)
      .post("/api/v1/interop/mcp/tools/notification_send_appointment_reminder/invoke")
      .set(doctor)
      .send({
        channel: "sms",
        recipient: "+15550101234",
        referenceId: "APT-501",
        message: "Reminder for your visit.",
        idempotencyKey: "mcp-write-01",
        approved: false,
      });
    expect(unapprovedWrite.status).toBe(409);

    // Approved write tool succeeds and returns compensating tool reference
    const approvedWrite = await request(app)
      .post("/api/v1/interop/mcp/tools/notification_send_appointment_reminder/invoke")
      .set(doctor)
      .send({
        channel: "sms",
        recipient: "+15550101234",
        referenceId: "APT-501",
        message: "Reminder for your visit.",
        idempotencyKey: "mcp-write-01",
        approved: true,
      });
    expect(approvedWrite.status).toBe(200);
    expect(approvedWrite.body.data.output.compensatingAction.tool).toBe(
      "notification_cancel_reminder"
    );

    const notifId = approvedWrite.body.data.output.notificationId as string;
    const compRes = await request(app)
      .post("/api/v1/interop/mcp/tools/notification_cancel_reminder/invoke")
      .set(doctor)
      .send({ notificationId: notifId, approved: true });
    expect(compRes.status).toBe(200);
    expect(compRes.body.data.output.status).toBe("cancelled");

    expect(
      audit.list().some((e) => e.action === "MCP_WRITE_UNAPPROVED")
    ).toBe(true);
  });
});
