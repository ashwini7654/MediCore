import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { AuditLog } from "../src/core/audit.js";
import { createSeedStore } from "../src/core/store.js";

function actorHeaders(
  role: string,
  userId: string,
  department = "Cardiology"
) {
  return {
    "x-actor-role": role,
    "x-actor-id": userId,
    "x-actor-department": department,
  };
}

function makeTestApp() {
  const store = createSeedStore();
  const audit = new AuditLog();
  const env = loadEnv({
    NODE_ENV: "test",
    API_PORT: "4000",
    AI_ENABLED: "false",
  });
  const app = createApp(env, { store, audit });
  return { app, store, audit };
}

describe("Hospital domain REST APIs", () => {
  it("fails closed with 401 when caller identity headers are missing", async () => {
    const { app } = makeTestApp();
    const res = await request(app).get("/api/v1/patients");

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
    expect(res.body.error.requestId).toBeTruthy();
  });

  it("registers a patient, rejects duplicate MRN, and returns paginated lists", async () => {
    const { app } = makeTestApp();
    const headers = actorHeaders("receptionist", "STF-2001", "Front Desk");

    const createRes = await request(app)
      .post("/api/v1/patients")
      .set(headers)
      .send({
        mrn: "MRN-99001",
        fullName: "Elena Brooks",
        dateOfBirth: "1991-06-15",
        phone: "+1-555-0199",
        primaryDoctorId: "DOC-3001",
        department: "Cardiology",
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.mrn).toBe("MRN-99001");
    expect(createRes.body.meta.requestId).toBeTruthy();

    const dupRes = await request(app)
      .post("/api/v1/patients")
      .set(headers)
      .send({
        mrn: "MRN-99001",
        fullName: "Duplicate Patient",
        dateOfBirth: "1991-06-15",
        phone: "+1-555-0198",
        primaryDoctorId: "DOC-3001",
        department: "Cardiology",
      });

    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error.code).toBe("CONFLICT");

    const listRes = await request(app)
      .get("/api/v1/patients?page=1&limit=2")
      .set(headers);

    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(2);
    expect(listRes.body.meta.pagination.limit).toBe(2);
    expect(listRes.body.meta.pagination.total).toBeGreaterThanOrEqual(5);

    const badPageRes = await request(app)
      .get("/api/v1/patients?page=0&limit=500")
      .set(headers);

    expect(badPageRes.status).toBe(400);
    expect(badPageRes.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("prevents overlapping provider schedules and overlapping appointments", async () => {
    const { app } = makeTestApp();
    const receptionist = actorHeaders("receptionist", "STF-2001", "Front Desk");

    const scheduleOverlap = await request(app)
      .post("/api/v1/schedules")
      .set(receptionist)
      .send({
        doctorId: "DOC-3001",
        doctorName: "Dr. Elena Carter",
        department: "Cardiology",
        startTime: "2026-12-22T10:00:00.000Z",
        endTime: "2026-12-22T13:00:00.000Z",
      });

    expect(scheduleOverlap.status).toBe(409);

    const newSchedule = await request(app)
      .post("/api/v1/schedules")
      .set(receptionist)
      .send({
        doctorId: "DOC-3001",
        doctorName: "Dr. Elena Carter",
        department: "Cardiology",
        startTime: "2026-12-23T09:00:00.000Z",
        endTime: "2026-12-23T12:00:00.000Z",
      });

    expect(newSchedule.status).toBe(201);

    const aptOverlap = await request(app)
      .post("/api/v1/appointments")
      .set(receptionist)
      .send({
        patientId: "PAT-1002",
        doctorId: "DOC-3001",
        department: "Cardiology",
        startTime: "2026-12-22T09:45:00.000Z",
        endTime: "2026-12-22T10:15:00.000Z",
        reason: "Overlapping visit",
      });

    expect(aptOverlap.status).toBe(409);

    const aptOk = await request(app)
      .post("/api/v1/appointments")
      .set(receptionist)
      .send({
        patientId: "PAT-1002",
        doctorId: "DOC-3001",
        department: "Cardiology",
        startTime: "2026-12-23T09:00:00.000Z",
        endTime: "2026-12-23T09:30:00.000Z",
        reason: "Follow-up consultation",
      });

    expect(aptOk.status).toBe(201);
    expect(aptOk.body.data.status).toBe("scheduled");

    const invalidTransition = await request(app)
      .patch(`/api/v1/appointments/${aptOk.body.data.id}/status`)
      .set(receptionist)
      .send({ status: "completed" });

    expect(invalidTransition.status).toBe(409);
  });

  it("enforces encounter, prescription, consent, and cross-patient authorization rules", async () => {
    const { app } = makeTestApp();
    const doctor = actorHeaders("doctor", "DOC-3001", "Cardiology");
    const patient = actorHeaders("patient", "PAT-1001", "Outpatient");
    const billing = actorHeaders("billing_officer", "BIL-6001", "Revenue");

    // Cross-patient access denied
    const crossPatient = await request(app)
      .get("/api/v1/patients/PAT-1002")
      .set(patient);
    expect(crossPatient.status).toBe(403);

    // Billing cannot access clinical encounters
    const billingEnc = await request(app)
      .get("/api/v1/encounters")
      .set(billing);
    expect(billingEnc.status).toBe(403);

    // Doctor cannot create encounter for revoked-consent patient
    const revokedEnc = await request(app)
      .post("/api/v1/encounters")
      .set(doctor)
      .send({
        patientId: "PAT-1004",
        encounterDate: "2026-12-22",
        diagnosisCode: "R00.0",
        diagnosisSummary: "Should be blocked",
        clinicalNote: "Revoked consent test",
      });
    expect(revokedEnc.status).toBe(403);

    // Doctor creates encounter and prescription for consenting patient
    const encRes = await request(app)
      .post("/api/v1/encounters")
      .set(doctor)
      .send({
        patientId: "PAT-1001",
        encounterDate: "2026-12-22",
        diagnosisCode: "I10",
        diagnosisSummary: "Blood pressure follow-up",
        clinicalNote: "Continue monitoring daily readings.",
      });
    expect(encRes.status).toBe(201);

    // Signing encounter locks it from further mutation
    const signRes = await request(app)
      .patch(`/api/v1/encounters/${encRes.body.data.id}`)
      .set(doctor)
      .send({ status: "signed" });
    expect(signRes.status).toBe(200);
    expect(signRes.body.data.status).toBe("signed");

    const editSignedRes = await request(app)
      .patch(`/api/v1/encounters/${encRes.body.data.id}`)
      .set(doctor)
      .send({ diagnosisSummary: "Attempted change after sign" });
    expect(editSignedRes.status).toBe(409);

    const rxRes = await request(app)
      .post("/api/v1/prescriptions")
      .set(doctor)
      .send({
        patientId: "PAT-1001",
        encounterId: encRes.body.data.id,
        medication: "Amlodipine",
        dosage: "5 mg",
        frequency: "Once daily",
      });
    expect(rxRes.status).toBe(201);

    // Patient revokes own consent -> immediately blocks doctor access
    const revokeRes = await request(app)
      .put("/api/v1/consents/PAT-1001")
      .set(patient)
      .send({ status: "revoked", scope: [] });
    expect(revokeRes.status).toBe(200);

    const blockedAfterRevoke = await request(app)
      .get("/api/v1/patients/PAT-1001")
      .set(doctor);
    expect(blockedAfterRevoke.status).toBe(403);
  });

  it("supports lab orders, finalized result validation, and billing workflow with role isolation", async () => {
    const { app } = makeTestApp();
    const doctor = actorHeaders("doctor", "DOC-3001", "Cardiology");
    const labTech = actorHeaders("lab_technician", "LAB-5001", "Laboratory");
    const billing = actorHeaders("billing_officer", "BIL-6001", "Revenue");

    const orderRes = await request(app)
      .post("/api/v1/labs")
      .set(doctor)
      .send({ patientId: "PAT-1001", testName: "HbA1c" });
    expect(orderRes.status).toBe(201);

    const missingUnitRes = await request(app)
      .patch(`/api/v1/labs/${orderRes.body.data.id}/result`)
      .set(labTech)
      .send({ specimenStatus: "final", resultValue: "5.4" });
    expect(missingUnitRes.status).toBe(400);

    const finalRes = await request(app)
      .patch(`/api/v1/labs/${orderRes.body.data.id}/result`)
      .set(labTech)
      .send({
        specimenStatus: "final",
        resultValue: "5.4",
        unit: "%",
        referenceRange: "4.0 - 5.6",
      });
    expect(finalRes.status).toBe(200);
    expect(finalRes.body.data.specimenStatus).toBe("final");

    // Lab technician cannot read billing invoices
    const labBilling = await request(app)
      .get("/api/v1/billing/invoices")
      .set(labTech);
    expect(labBilling.status).toBe(403);

    // Billing creates invoice and marks it paid
    const invRes = await request(app)
      .post("/api/v1/billing/invoices")
      .set(billing)
      .send({
        patientId: "PAT-1001",
        serviceCategory: "HbA1c Lab Panel",
        amountUsd: 65,
        dueDate: "2027-01-15",
      });
    expect(invRes.status).toBe(201);

    const paidRes = await request(app)
      .patch(`/api/v1/billing/invoices/${invRes.body.data.id}/status`)
      .set(billing)
      .send({ status: "paid" });
    expect(paidRes.status).toBe(200);
    expect(paidRes.body.data.status).toBe("paid");

    // Paid invoice cannot transition back to issued
    const invalidPaid = await request(app)
      .patch(`/api/v1/billing/invoices/${invRes.body.data.id}/status`)
      .set(billing)
      .send({ status: "issued" });
    expect(invalidPaid.status).toBe(409);
  });

  it("records audit events without sensitive clinical notes and restricts audit endpoint to admin", async () => {
    const { app } = makeTestApp();
    const doctor = actorHeaders("doctor", "DOC-3001", "Cardiology");
    const admin = actorHeaders("admin", "ADM-7001", "Operations");

    await request(app)
      .post("/api/v1/encounters")
      .set(doctor)
      .set("X-Request-Id", "corr-audit-001")
      .send({
        patientId: "PAT-1001",
        encounterDate: "2026-12-22",
        diagnosisCode: "I10",
        diagnosisSummary: "Private diagnosis text",
        clinicalNote: "Sensitive clinical narrative",
      });

    const deniedAudit = await request(app).get("/api/v1/audit").set(doctor);
    expect(deniedAudit.status).toBe(403);

    const adminAudit = await request(app).get("/api/v1/audit").set(admin);
    expect(adminAudit.status).toBe(200);
    const matching = adminAudit.body.data.find(
      (entry: { requestId: string }) => entry.requestId === "corr-audit-001"
    );
    expect(matching).toBeTruthy();
    expect(JSON.stringify(matching)).not.toContain("Sensitive clinical narrative");
    expect(JSON.stringify(matching)).not.toContain("Private diagnosis text");
  });
});
