import { Router } from "express";
import { z } from "zod";
import type { AuditLog } from "../core/audit.js";
import { getActor, requireRoles } from "../core/auth.js";
import { forbidden, notFound } from "../core/errors.js";
import { getRequestId, parsePagination, sendData, sendList } from "../core/http.js";
import type { HospitalStore } from "../core/store.js";
import { validateBody } from "../core/validate.js";

const createPrescriptionSchema = z.object({
  patientId: z.string().trim().min(2).max(64),
  encounterId: z.string().trim().min(2).max(64).optional(),
  medication: z.string().trim().min(2).max(120),
  dosage: z.string().trim().min(1).max(64),
  frequency: z.string().trim().min(2).max(64),
});

export function createPrescriptionsRouter(
  store: HospitalStore,
  audit: AuditLog
) {
  const router = Router();

  router.get("/", requireRoles("patient", "doctor", "nurse"), (req, res) => {
    const actor = getActor(res);
    const pagination = parsePagination(req);

    const visible = store.prescriptions.filter((rx) => {
      if (actor.role === "patient") {
        return rx.patientId === actor.patientId;
      }
      const patient = store.patients.find((p) => p.id === rx.patientId);
      if (!patient || patient.consentStatus === "revoked") {
        return false;
      }
      if (actor.role === "doctor") {
        return rx.doctorId === actor.userId;
      }
      return patient.department === actor.department;
    });

    sendList(res, visible, pagination);
  });

  router.post("/", requireRoles("doctor"), (req, res) => {
    const actor = getActor(res);
    const body = validateBody(createPrescriptionSchema, req);
    const patient = store.patients.find((p) => p.id === body.patientId);

    if (!patient) {
      throw notFound("Patient record not found.");
    }

    if (patient.consentStatus === "revoked") {
      throw forbidden(
        "Cannot issue prescription when patient consent is revoked."
      );
    }

    const prescription = {
      id: store.nextId("RX"),
      patientId: body.patientId,
      doctorId: actor.userId,
      encounterId: body.encounterId,
      medication: body.medication,
      dosage: body.dosage,
      frequency: body.frequency,
      status: "active" as const,
      prescribedAt: new Date().toISOString(),
    };

    store.prescriptions.push(prescription);

    audit.record({
      requestId: getRequestId(res),
      actorId: actor.userId,
      actorRole: actor.role,
      action: "CREATE_PRESCRIPTION",
      resourceType: "prescription",
      resourceId: prescription.id,
      outcome: "allowed",
    });

    sendData(res, 201, prescription);
  });

  return router;
}
