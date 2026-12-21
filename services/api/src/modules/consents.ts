import { Router } from "express";
import { z } from "zod";
import type { AuditLog } from "../core/audit.js";
import { getActor, requireRoles } from "../core/auth.js";
import { forbidden, notFound } from "../core/errors.js";
import { getRequestId, parsePagination, sendData, sendList } from "../core/http.js";
import type { HospitalStore } from "../core/store.js";
import { validateBody } from "../core/validate.js";

const upsertConsentSchema = z.object({
  status: z.enum(["granted", "restricted", "revoked"]),
  scope: z.array(z.string().trim().min(1).max(64)).max(10).default([]),
});

export function createConsentsRouter(store: HospitalStore, audit: AuditLog) {
  const router = Router();

  router.get("/", requireRoles("patient", "doctor", "admin"), (req, res) => {
    const actor = getActor(res);
    const pagination = parsePagination(req);

    const visible = store.consents.filter((record) => {
      if (actor.role === "patient") {
        return record.patientId === actor.patientId;
      }
      if (actor.role === "doctor") {
        const patient = store.patients.find((p) => p.id === record.patientId);
        return patient?.primaryDoctorId === actor.userId;
      }
      return true;
    });

    sendList(res, visible, pagination);
  });

  router.put("/:patientId", requireRoles("patient", "admin"), (req, res) => {
    const actor = getActor(res);
    const patient = store.patients.find((p) => p.id === req.params.patientId);

    if (!patient) {
      throw notFound("Patient record not found.");
    }

    if (actor.role === "patient" && patient.id !== actor.patientId) {
      throw forbidden("Patients may only manage their own consent settings.");
    }

    const body = validateBody(upsertConsentSchema, req);
    const now = new Date().toISOString();

    patient.consentStatus = body.status;

    const existing = store.consents.find((c) => c.patientId === patient.id);
    const nextRecord = {
      patientId: patient.id,
      status: body.status,
      scope: body.status === "revoked" ? [] : body.scope,
      updatedBy: actor.userId,
      updatedAt: now,
    };

    if (existing) {
      Object.assign(existing, nextRecord);
    } else {
      store.consents.push(nextRecord);
    }

    audit.record({
      requestId: getRequestId(res),
      actorId: actor.userId,
      actorRole: actor.role,
      action: "UPDATE_CONSENT",
      resourceType: "consent",
      resourceId: patient.id,
      outcome: "allowed",
    });

    sendData(res, 200, nextRecord);
  });

  return router;
}
