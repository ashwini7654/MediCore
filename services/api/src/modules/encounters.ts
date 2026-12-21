import { Router } from "express";
import { z } from "zod";
import type { AuditLog } from "../core/audit.js";
import { getActor, requireRoles } from "../core/auth.js";
import { conflict, forbidden, notFound } from "../core/errors.js";
import { getRequestId, parsePagination, sendData, sendList } from "../core/http.js";
import type { HospitalStore } from "../core/store.js";
import { validateBody } from "../core/validate.js";

const createEncounterSchema = z.object({
  patientId: z.string().trim().min(2).max(64),
  encounterDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  diagnosisCode: z.string().trim().min(2).max(16),
  diagnosisSummary: z.string().trim().min(3).max(240),
  clinicalNote: z.string().trim().min(3).max(2000),
});

const updateEncounterSchema = z.object({
  diagnosisCode: z.string().trim().min(2).max(16).optional(),
  diagnosisSummary: z.string().trim().min(3).max(240).optional(),
  clinicalNote: z.string().trim().min(3).max(2000).optional(),
  status: z.enum(["open", "signed"]).optional(),
});

export function createEncountersRouter(store: HospitalStore, audit: AuditLog) {
  const router = Router();

  router.get("/", requireRoles("patient", "doctor", "nurse"), (req, res) => {
    const actor = getActor(res);
    const pagination = parsePagination(req);

    const allowedPatients = new Set(
      store.patients
        .filter((p) => actor.role === "patient" || p.consentStatus !== "revoked")
        .map((p) => p.id)
    );

    const visible = store.encounters.filter((enc) => {
      if (!allowedPatients.has(enc.patientId)) {
        return false;
      }
      if (actor.role === "patient") {
        return enc.patientId === actor.patientId && enc.status === "signed";
      }
      if (actor.role === "doctor") {
        return enc.doctorId === actor.userId;
      }
      return enc.department === actor.department;
    });

    audit.record({
      requestId: getRequestId(res),
      actorId: actor.userId,
      actorRole: actor.role,
      action: "LIST_ENCOUNTERS",
      resourceType: "encounter",
      resourceId: "*",
      outcome: "allowed",
    });

    sendList(res, visible, pagination);
  });

  router.post("/", requireRoles("doctor"), (req, res) => {
    const actor = getActor(res);
    const body = validateBody(createEncounterSchema, req);
    const patient = store.patients.find((p) => p.id === body.patientId);

    if (!patient) {
      throw notFound("Patient record not found.");
    }

    if (patient.consentStatus === "revoked") {
      audit.record({
        requestId: getRequestId(res),
        actorId: actor.userId,
        actorRole: actor.role,
        action: "CREATE_ENCOUNTER",
        resourceType: "encounter",
        resourceId: patient.id,
        outcome: "denied",
        reason: "consent_revoked",
      });
      throw forbidden("Cannot create encounter when patient consent is revoked.");
    }

    const encounter = {
      id: store.nextId("ENC"),
      patientId: patient.id,
      doctorId: actor.userId,
      department: actor.department,
      encounterDate: body.encounterDate,
      diagnosisCode: body.diagnosisCode,
      diagnosisSummary: body.diagnosisSummary,
      clinicalNote: body.clinicalNote,
      status: "open" as const,
      createdAt: new Date().toISOString(),
    };

    store.encounters.push(encounter);

    audit.record({
      requestId: getRequestId(res),
      actorId: actor.userId,
      actorRole: actor.role,
      action: "CREATE_ENCOUNTER",
      resourceType: "encounter",
      resourceId: encounter.id,
      outcome: "allowed",
    });

    sendData(res, 201, encounter);
  });

  router.patch("/:id", requireRoles("doctor"), (req, res) => {
    const actor = getActor(res);
    const encounter = store.encounters.find((e) => e.id === req.params.id);

    if (!encounter) {
      throw notFound("Encounter not found.");
    }

    if (encounter.doctorId !== actor.userId) {
      throw forbidden("Only the attending doctor may update this encounter.");
    }

    if (encounter.status === "signed") {
      throw conflict("Signed encounters cannot be modified.");
    }

    const body = validateBody(updateEncounterSchema, req);
    if (body.diagnosisCode !== undefined) {
      encounter.diagnosisCode = body.diagnosisCode;
    }
    if (body.diagnosisSummary !== undefined) {
      encounter.diagnosisSummary = body.diagnosisSummary;
    }
    if (body.clinicalNote !== undefined) {
      encounter.clinicalNote = body.clinicalNote;
    }
    if (body.status === "signed") {
      encounter.status = "signed";
      encounter.signedAt = new Date().toISOString();
    }

    audit.record({
      requestId: getRequestId(res),
      actorId: actor.userId,
      actorRole: actor.role,
      action: "UPDATE_ENCOUNTER",
      resourceType: "encounter",
      resourceId: encounter.id,
      outcome: "allowed",
    });

    sendData(res, 200, encounter);
  });

  return router;
}
