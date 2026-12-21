import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { AuditLog } from "../src/core/audit.js";
import { createSeedStore } from "../src/core/store.js";

function actorHeaders(role: string, userId: string, department = "Cardiology") {
  return {
    "x-actor-role": role,
    "x-actor-id": userId,
    "x-actor-department": department,
  };
}

function makeApp() {
  const store = createSeedStore();
  const audit = new AuditLog();
  const env = loadEnv({
    NODE_ENV: "test",
    ALLOW_LEGACY_ACTOR_HEADERS: "true",
    AI_ENABLED: "false",
  });
  return { app: createApp(env, { store, audit }), store, audit };
}

describe("Privacy and clinical workflow regression suite", () => {
  it("resolves high-concurrency booking collisions with exactly one winner", async () => {
    const { app, store } = makeApp();
    const receptionist = actorHeaders("receptionist", "STF-2001", "Front Desk");
    const targetStart = "2026-12-28T09:00:00.000Z";
    const targetEnd = "2026-12-28T09:30:00.000Z";

    const attempts = await Promise.all(
      ["PAT-1001", "PAT-1002", "PAT-1003", "PAT-1001", "PAT-1002"].map(
        (patientId, idx) =>
          request(app)
            .post("/api/v1/workflows/appointments/book")
            .set(receptionist)
            .send({
              patientId,
              doctorId: "DOC-3001",
              department: "Cardiology",
              startTime: targetStart,
              endTime: targetEnd,
              timeZone: "UTC",
              reason: `Collision race ${idx}`,
            })
      )
    );

    const created = attempts.filter((res) => res.status === 201);
    const conflicts = attempts.filter((res) => res.status === 409);

    expect(created).toHaveLength(1);
    expect(conflicts).toHaveLength(4);
    expect(
      store.appointments.filter((a) => a.startTime === targetStart)
    ).toHaveLength(1);
  });

  it("enforces strict role boundaries and blocks cross-patient IDOR attempts", async () => {
    const { app, audit } = makeApp();
    const patient = actorHeaders("patient", "PAT-1001", "Outpatient");
    const billing = actorHeaders("billing_officer", "BIL-6001", "Revenue");
    const lab = actorHeaders("lab_technician", "LAB-5001", "Laboratory");
    const receptionist = actorHeaders("receptionist", "STF-2001", "Front Desk");

    // Cross-patient IDOR checks
    expect(
      (await request(app).get("/api/v1/patients/PAT-1002").set(patient)).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch("/api/v1/patients/PAT-1002")
          .set(patient)
          .send({ phone: "+1-555-9999" })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .put("/api/v1/consents/PAT-1002")
          .set(patient)
          .send({ status: "revoked", scope: [] })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get("/api/v1/interop/fhir/Patient/PAT-1002/bundle")
          .set(patient)
      ).status
    ).toBe(403);

    // Cross-role isolation checks
    for (const denied of [
      request(app).get("/api/v1/encounters").set(billing),
      request(app).get("/api/v1/prescriptions").set(billing),
      request(app).get("/api/v1/labs").set(billing),
      request(app).get("/api/v1/billing/invoices").set(lab),
      request(app).get("/api/v1/encounters").set(lab),
      request(app).get("/api/v1/encounters").set(receptionist),
      request(app).get("/api/v1/prescriptions").set(receptionist),
      request(app).get("/api/v1/labs").set(receptionist),
    ]) {
      expect((await denied).status).toBe(403);
    }

    expect(audit.list().some((e) => e.outcome === "denied")).toBe(true);
  });

  it("applies consent grant, revocation, and re-grant changes immediately", async () => {
    const { app, audit } = makeApp();
    const patient = actorHeaders("patient", "PAT-1001", "Outpatient");
    const doctor = actorHeaders("doctor", "DOC-3001");

    // Granted initially
    expect(
      (await request(app).get("/api/v1/patients/PAT-1001").set(doctor)).status
    ).toBe(200);

    // Revoke consent -> immediate block on profile, FHIR bundle, and new encounters
    const revokeRes = await request(app)
      .put("/api/v1/consents/PAT-1001")
      .set(patient)
      .send({ status: "revoked", scope: [] });
    expect(revokeRes.status).toBe(200);

    expect(
      (await request(app).get("/api/v1/patients/PAT-1001").set(doctor)).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get("/api/v1/interop/fhir/Patient/PAT-1001/bundle")
          .set(doctor)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post("/api/v1/encounters")
          .set(doctor)
          .send({
            patientId: "PAT-1001",
            encounterDate: "2026-12-22",
            diagnosisCode: "I10",
            diagnosisSummary: "Blocked while revoked",
            clinicalNote: "Sensitive note must not be logged",
          })
      ).status
    ).toBe(403);

    // Re-grant consent -> access restored cleanly
    const grantRes = await request(app)
      .put("/api/v1/consents/PAT-1001")
      .set(patient)
      .send({ status: "granted", scope: ["clinical_care", "laboratory"] });
    expect(grantRes.status).toBe(200);
    expect(
      (await request(app).get("/api/v1/patients/PAT-1001").set(doctor)).status
    ).toBe(200);

    const serializedAudit = JSON.stringify(audit.list());
    expect(serializedAudit).toContain("UPDATE_CONSENT");
    expect(serializedAudit).not.toContain("Sensitive note must not be logged");
  });

  it("rejects invalid prescriptions and missing/incomplete lab result metadata", async () => {
    const { app } = makeApp();
    const doctor = actorHeaders("doctor", "DOC-3001");
    const lab = actorHeaders("lab_technician", "LAB-5001", "Laboratory");

    const badRx = await request(app)
      .post("/api/v1/prescriptions")
      .set(doctor)
      .send({
        patientId: "PAT-1001",
        medication: "L",
        dosage: "",
        frequency: "x",
      });
    expect(badRx.status).toBe(400);
    expect(badRx.body.error.code).toBe("VALIDATION_ERROR");

    const orderRes = await request(app)
      .post("/api/v1/labs")
      .set(doctor)
      .send({ patientId: "PAT-1001", testName: "Sodium" });
    const labId = orderRes.body.data.id as string;

    // Missing unit and referenceRange on final result
    const incompleteLab = await request(app)
      .patch(`/api/v1/labs/${labId}/result`)
      .set(lab)
      .send({ specimenStatus: "final", resultValue: "140" });
    expect(incompleteLab.status).toBe(400);
  });

  it("records audit events for sensitive reads, writes, and denials with correlation IDs", async () => {
    const { app, audit } = makeApp();
    const doctor = actorHeaders("doctor", "DOC-3001");
    const billing = actorHeaders("billing_officer", "BIL-6001", "Revenue");

    await request(app)
      .get("/api/v1/patients/PAT-1001")
      .set(doctor)
      .set("X-Request-Id", "audit-read-1");
    await request(app)
      .get("/api/v1/patients/PAT-1004")
      .set(doctor)
      .set("X-Request-Id", "audit-deny-1");
    await request(app)
      .post("/api/v1/billing/invoices")
      .set(billing)
      .set("X-Request-Id", "audit-write-1")
      .send({
        patientId: "PAT-1001",
        serviceCategory: "Lab Follow-Up",
        amountUsd: 45,
        dueDate: "2027-01-20",
      });

    const entries = audit.list();
    expect(entries.some((e) => e.requestId === "audit-read-1" && e.outcome === "allowed")).toBe(true);
    expect(entries.some((e) => e.requestId === "audit-deny-1" && e.outcome === "denied")).toBe(true);
    expect(entries.some((e) => e.requestId === "audit-write-1" && e.action === "CREATE_INVOICE")).toBe(true);
  });
});
