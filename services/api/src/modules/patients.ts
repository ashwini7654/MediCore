import { Router } from "express";
import { z } from "zod";
import type { AuditLog } from "../core/audit.js";
import { getActor, requireRoles } from "../core/auth.js";
import { conflict, forbidden, notFound } from "../core/errors.js";
import { getRequestId, parsePagination, sendData, sendList } from "../core/http.js";
import type { HospitalStore } from "../core/store.js";
import { validateBody } from "../core/validate.js";

const createPatientSchema = z.object({
  mrn: z.string().trim().min(4).max(32),
  fullName: z.string().trim().min(2).max(120),
  dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format."),
  phone: z.string().trim().min(7).max(24),
  primaryDoctorId: z.string().trim().min(2).max(64),
  department: z.string().trim().min(2).max(64),
});

const updatePatientSchema = z
  .object({
    phone: z.string().trim().min(7).max(24).optional(),
    department: z.string().trim().min(2).max(64).optional(),
    primaryDoctorId: z.string().trim().min(2).max(64).optional(),
  })
  .refine((val) => Object.keys(val).length > 0, {
    message: "Provide at least one field to update.",
  });

export function createPatientsRouter(store: HospitalStore, audit: AuditLog) {
  const router = Router();

  router.get(
    "/",
    requireRoles("patient", "receptionist", "doctor", "nurse", "admin"),
    (req, res) => {
      const actor = getActor(res);
      const pagination = parsePagination(req);

      const visible = store.patients.filter((patient) => {
        if (actor.role === "patient") {
          return patient.id === actor.patientId;
        }
        if (actor.role === "doctor") {
          return (
            patient.primaryDoctorId === actor.userId &&
            patient.consentStatus !== "revoked"
          );
        }
        if (actor.role === "nurse") {
          return (
            patient.department === actor.department &&
            patient.consentStatus !== "revoked"
          );
        }
        return true;
      });

      audit.record({
        requestId: getRequestId(res),
        actorId: actor.userId,
        actorRole: actor.role,
        action: "LIST_PATIENTS",
        resourceType: "patient",
        resourceId: "*",
        outcome: "allowed",
      });

      sendList(res, visible, pagination);
    }
  );

  router.get(
    "/:id",
    requireRoles("patient", "receptionist", "doctor", "nurse", "admin"),
    (req, res) => {
      const actor = getActor(res);
      const patient = store.patients.find((p) => p.id === req.params.id);

      if (!patient) {
        throw notFound("Patient record not found.");
      }

      if (actor.role === "patient" && patient.id !== actor.patientId) {
        audit.record({
          requestId: getRequestId(res),
          actorId: actor.userId,
          actorRole: actor.role,
          action: "READ_PATIENT",
          resourceType: "patient",
          resourceId: patient.id,
          outcome: "denied",
          reason: "cross_patient_access",
        });
        throw forbidden("Patients may only access their own profile.");
      }

      if (
        actor.role === "doctor" &&
        patient.primaryDoctorId !== actor.userId
      ) {
        audit.record({
          requestId: getRequestId(res),
          actorId: actor.userId,
          actorRole: actor.role,
          action: "READ_PATIENT",
          resourceType: "patient",
          resourceId: patient.id,
          outcome: "denied",
          reason: "not_assigned_provider",
        });
        throw forbidden("Doctors may only access assigned patients.");
      }

      if (
        actor.role === "nurse" &&
        patient.department !== actor.department
      ) {
        audit.record({
          requestId: getRequestId(res),
          actorId: actor.userId,
          actorRole: actor.role,
          action: "READ_PATIENT",
          resourceType: "patient",
          resourceId: patient.id,
          outcome: "denied",
          reason: "cross_department_access",
        });
        throw forbidden("Nurses may only access patients in their department.");
      }

      if (
        (actor.role === "doctor" || actor.role === "nurse") &&
        patient.consentStatus === "revoked"
      ) {
        audit.record({
          requestId: getRequestId(res),
          actorId: actor.userId,
          actorRole: actor.role,
          action: "READ_PATIENT",
          resourceType: "patient",
          resourceId: patient.id,
          outcome: "denied",
          reason: "consent_revoked",
        });
        throw forbidden("Patient consent has been revoked.");
      }

      audit.record({
        requestId: getRequestId(res),
        actorId: actor.userId,
        actorRole: actor.role,
        action: "READ_PATIENT",
        resourceType: "patient",
        resourceId: patient.id,
        outcome: "allowed",
      });

      sendData(res, 200, patient);
    }
  );

  router.post("/", requireRoles("receptionist", "admin"), (req, res) => {
    const actor = getActor(res);
    const body = validateBody(createPatientSchema, req);

    if (store.patients.some((p) => p.mrn === body.mrn)) {
      throw conflict("A patient with this MRN already exists.");
    }

    const now = new Date().toISOString();
    const patient = {
      id: store.nextId("PAT"),
      ...body,
      consentStatus: "granted" as const,
      createdAt: now,
    };

    store.patients.push(patient);
    store.consents.push({
      patientId: patient.id,
      status: "granted",
      scope: ["clinical_care", "laboratory", "billing"],
      updatedBy: actor.userId,
      updatedAt: now,
    });

    audit.record({
      requestId: getRequestId(res),
      actorId: actor.userId,
      actorRole: actor.role,
      action: "CREATE_PATIENT",
      resourceType: "patient",
      resourceId: patient.id,
      outcome: "allowed",
    });

    sendData(res, 201, patient);
  });

  router.patch(
    "/:id",
    requireRoles("patient", "receptionist", "admin"),
    (req, res) => {
      const actor = getActor(res);
      const patient = store.patients.find((p) => p.id === req.params.id);

      if (!patient) {
        throw notFound("Patient record not found.");
      }

      if (actor.role === "patient" && patient.id !== actor.patientId) {
        throw forbidden("Patients may only update their own profile.");
      }

      const body = validateBody(updatePatientSchema, req);
      if (actor.role === "patient" && (body.department || body.primaryDoctorId)) {
        throw forbidden("Patients may only update contact phone number.");
      }

      if (body.phone !== undefined) {
        patient.phone = body.phone;
      }
      if (body.department !== undefined) {
        patient.department = body.department;
      }
      if (body.primaryDoctorId !== undefined) {
        patient.primaryDoctorId = body.primaryDoctorId;
      }

      audit.record({
        requestId: getRequestId(res),
        actorId: actor.userId,
        actorRole: actor.role,
        action: "UPDATE_PATIENT",
        resourceType: "patient",
        resourceId: patient.id,
        outcome: "allowed",
      });

      sendData(res, 200, patient);
    }
  );

  return router;
}
