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

describe("Appointment and care workflow engine", () => {
  it("prevents overlapping concurrent bookings safely and formats local time zones", async () => {
    const { app, store } = makeApp();
    const receptionist = actorHeaders("receptionist", "STF-2001", "Front Desk");

    const basePayload = {
      patientId: "PAT-1002",
      doctorId: "DOC-3001",
      department: "Cardiology",
      startTime: "2026-12-23T10:00:00.000Z",
      endTime: "2026-12-23T10:30:00.000Z",
      timeZone: "Asia/Kolkata",
      reason: "Concurrent slot check",
    };

    const [first, second] = await Promise.all([
      request(app)
        .post("/api/v1/workflows/appointments/book")
        .set(receptionist)
        .send(basePayload),
      request(app)
        .post("/api/v1/workflows/appointments/book")
        .set(receptionist)
        .send({ ...basePayload, patientId: "PAT-1001" }),
    ]);

    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([201, 409]);

    const created = first.status === 201 ? first : second;
    expect(created.body.data.localWindow).toContain("15:30");

    // Verify only one appointment was inserted for that window
    const matching = store.appointments.filter(
      (a) => a.startTime === basePayload.startTime
    );
    expect(matching).toHaveLength(1);

    // Invalid time zone fails cleanly with 400
    const badTz = await request(app)
      .post("/api/v1/workflows/appointments/book")
      .set(receptionist)
      .send({ ...basePayload, timeZone: "Not/A_Zone" });
    expect(badTz.status).toBe(400);
  });

  it("handles idempotent retries and promotes waitlisted bookings on cancellation", async () => {
    const { app, store } = makeApp();
    const receptionist = actorHeaders("receptionist", "STF-2001", "Front Desk");

    // First booking with idempotency key
    const book1 = await request(app)
      .post("/api/v1/workflows/appointments/book")
      .set(receptionist)
      .send({
        patientId: "PAT-1001",
        doctorId: "DOC-3002",
        department: "Internal Medicine",
        startTime: "2026-12-24T10:00:00.000Z",
        endTime: "2026-12-24T10:30:00.000Z",
        timeZone: "UTC",
        reason: "Primary visit",
        idempotencyKey: "idem-book-2026-01",
      });
    expect(book1.status).toBe(201);
    expect(book1.body.data.replayed).toBe(false);

    // Retry with same idempotency key returns original appointment without duplicate
    const book2 = await request(app)
      .post("/api/v1/workflows/appointments/book")
      .set(receptionist)
      .send({
        patientId: "PAT-1001",
        doctorId: "DOC-3002",
        department: "Internal Medicine",
        startTime: "2026-12-24T10:00:00.000Z",
        endTime: "2026-12-24T10:30:00.000Z",
        timeZone: "UTC",
        reason: "Primary visit",
        idempotencyKey: "idem-book-2026-01",
      });
    expect(book2.status).toBe(200);
    expect(book2.body.data.replayed).toBe(true);
    expect(book2.body.data.appointment.id).toBe(book1.body.data.appointment.id);

    // Add waitlisted booking for the same slot
    const wait = await request(app)
      .post("/api/v1/workflows/appointments/book")
      .set(receptionist)
      .send({
        patientId: "PAT-1002",
        doctorId: "DOC-3002",
        department: "Internal Medicine",
        startTime: "2026-12-24T10:00:00.000Z",
        endTime: "2026-12-24T10:30:00.000Z",
        timeZone: "UTC",
        reason: "Waitlist visit",
        waitlisted: true,
      });
    expect(wait.status).toBe(201);
    expect(wait.body.data.appointment.status).toBe("waitlisted");

    // Cancel primary booking -> promotes waitlisted booking automatically
    const cancel = await request(app)
      .post(`/api/v1/workflows/appointments/${book1.body.data.appointment.id}/cancel`)
      .set(receptionist);
    expect(cancel.status).toBe(200);
    expect(cancel.body.data.cancelled.status).toBe("cancelled");
    expect(cancel.body.data.promoted.id).toBe(wait.body.data.appointment.id);
    expect(cancel.body.data.promoted.status).toBe("scheduled");
    expect(
      store.appointments.find((a) => a.id === wait.body.data.appointment.id)
        ?.status
    ).toBe("scheduled");
  });

  it("enforces controlled prescription and laboratory lifecycle transitions", async () => {
    const { app } = makeApp();
    const doctor = actorHeaders("doctor", "DOC-3001");
    const labTech = actorHeaders("lab_technician", "LAB-5001", "Laboratory");

    // Prescription: active -> hold -> completed -> reject further change
    const holdRes = await request(app)
      .patch("/api/v1/workflows/prescriptions/RX-801/status")
      .set(doctor)
      .send({ status: "hold" });
    expect(holdRes.status).toBe(200);
    expect(holdRes.body.data.status).toBe("hold");

    const doneRes = await request(app)
      .patch("/api/v1/workflows/prescriptions/RX-801/status")
      .set(doctor)
      .send({ status: "completed" });
    expect(doneRes.status).toBe(200);

    const reopenRes = await request(app)
      .patch("/api/v1/workflows/prescriptions/RX-801/status")
      .set(doctor)
      .send({ status: "active" });
    expect(reopenRes.status).toBe(409);

    // Lab: create order (ordered) -> cannot jump directly to final
    const orderRes = await request(app)
      .post("/api/v1/labs")
      .set(doctor)
      .send({ patientId: "PAT-1001", testName: "Glucose" });
    const labId = orderRes.body.data.id as string;

    const jumpRes = await request(app)
      .patch(`/api/v1/workflows/labs/${labId}/status`)
      .set(labTech)
      .send({
        specimenStatus: "final",
        resultValue: "92",
        unit: "mg/dL",
        referenceRange: "70 - 99",
      });
    expect(jumpRes.status).toBe(409);

    expect(
      (
        await request(app)
          .patch(`/api/v1/workflows/labs/${labId}/status`)
          .set(labTech)
          .send({ specimenStatus: "collected" })
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .patch(`/api/v1/workflows/labs/${labId}/status`)
          .set(labTech)
          .send({ specimenStatus: "processing" })
      ).status
    ).toBe(200);
    expect(
      (
        await request(app)
          .patch(`/api/v1/workflows/labs/${labId}/status`)
          .set(labTech)
          .send({
            specimenStatus: "final",
            resultValue: "92",
            unit: "mg/dL",
            referenceRange: "70 - 99",
          })
      ).status
    ).toBe(200);
  });
});

describe("Bounded stateful agentic workflow", () => {
  it("checkpoints at await_approval, requires authorized human approval, and resumes idempotently", async () => {
    const { app, store } = makeApp();
    const patient = actorHeaders("patient", "PAT-1001", "Outpatient");
    const doctor = actorHeaders("doctor", "DOC-3001");

    const startRes = await request(app)
      .post("/api/v1/workflows/agent/start")
      .set(patient)
      .send({
        patientId: "PAT-1001",
        doctorId: "DOC-3002",
        department: "Internal Medicine",
        startTime: "2026-12-25T11:00:00.000Z",
        endTime: "2026-12-25T11:30:00.000Z",
        timeZone: "UTC",
        reason: "Annual checkup",
        idempotencyKey: "agent-book-key-01",
      });

    expect(startRes.status).toBe(201);
    const cp = startRes.body.data.checkpoint;
    expect(cp.status).toBe("waiting_approval");
    expect(cp.currentNode).toBe("await_approval");
    expect(cp.createdAppointmentId).toBeUndefined();

    // Starting again with same idempotencyKey returns existing checkpoint
    const dupStart = await request(app)
      .post("/api/v1/workflows/agent/start")
      .set(patient)
      .send({
        patientId: "PAT-1001",
        doctorId: "DOC-3002",
        department: "Internal Medicine",
        startTime: "2026-12-25T11:00:00.000Z",
        endTime: "2026-12-25T11:30:00.000Z",
        timeZone: "UTC",
        reason: "Annual checkup",
        idempotencyKey: "agent-book-key-01",
      });
    expect(dupStart.status).toBe(200);
    expect(dupStart.body.data.replayed).toBe(true);
    expect(dupStart.body.data.checkpoint.runId).toBe(cp.runId);

    // Patient role cannot approve consequential booking action
    const unauthorizedApprove = await request(app)
      .post(`/api/v1/workflows/agent/${cp.runId}/approve`)
      .set(patient)
      .send({ decision: "approved", rationale: "Self-approval attempt" });
    expect(unauthorizedApprove.status).toBe(403);

    // Authorized doctor approves -> executes once and completes
    const approved = await request(app)
      .post(`/api/v1/workflows/agent/${cp.runId}/approve`)
      .set(doctor)
      .send({ decision: "approved", rationale: "Confirmed provider availability" });
    expect(approved.status).toBe(200);
    expect(approved.body.data.checkpoint.status).toBe("completed");
    const createdId = approved.body.data.checkpoint.createdAppointmentId as string;
    expect(createdId).toBeTruthy();

    // Re-resuming completed run is idempotent
    const retryResume = await request(app)
      .post(`/api/v1/workflows/agent/${cp.runId}/approve`)
      .set(doctor)
      .send({ decision: "approved", rationale: "Duplicate retry" });
    expect(retryResume.status).toBe(200);
    expect(retryResume.body.data.replayed).toBe(true);
    expect(retryResume.body.data.checkpoint.createdAppointmentId).toBe(createdId);
    expect(
      store.appointments.filter((a) => a.startTime === "2026-12-25T11:00:00.000Z")
    ).toHaveLength(1);
  });

  it("escalates cleanly when iteration bound is exceeded or slot conflicts", async () => {
    const { app } = makeApp();
    const receptionist = actorHeaders("receptionist", "STF-2001", "Front Desk");

    // Iteration bound of 1 stops safely and escalates
    const boundedRes = await request(app)
      .post("/api/v1/workflows/agent/start")
      .set(receptionist)
      .send({
        patientId: "PAT-1001",
        doctorId: "DOC-3002",
        department: "Internal Medicine",
        startTime: "2026-12-26T10:00:00.000Z",
        endTime: "2026-12-26T10:30:00.000Z",
        timeZone: "UTC",
        reason: "Bound test",
        idempotencyKey: "agent-bound-01",
        maxSteps: 1,
      });
    expect(boundedRes.status).toBe(201);
    expect(boundedRes.body.data.checkpoint.status).toBe("escalated");
    expect(boundedRes.body.data.checkpoint.escalationReason).toBe(
      "max_iterations_exceeded"
    );

    // Overlapping slot escalates cleanly instead of double-booking
    const conflictRes = await request(app)
      .post("/api/v1/workflows/agent/start")
      .set(receptionist)
      .send({
        patientId: "PAT-1002",
        doctorId: "DOC-3001",
        department: "Cardiology",
        startTime: "2026-12-22T09:40:00.000Z",
        endTime: "2026-12-22T10:00:00.000Z",
        timeZone: "UTC",
        reason: "Conflict check",
        idempotencyKey: "agent-conflict-01",
      });
    expect(conflictRes.status).toBe(201);
    expect(conflictRes.body.data.checkpoint.status).toBe("escalated");
    expect(conflictRes.body.data.checkpoint.escalationReason).toBe(
      "slot_conflict"
    );
  });
});
