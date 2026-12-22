import { Router } from "express";
import { z } from "zod";
import type { AuditLog } from "../core/audit.js";
import { getActor, requireRoles } from "../core/auth.js";
import { badRequest, forbidden, notFound } from "../core/errors.js";
import { getRequestId, parsePagination, sendData, sendList } from "../core/http.js";
import type { HospitalStore } from "../core/store.js";
import { validateBody } from "../core/validate.js";

const createLabOrderSchema = z.object({
  patientId: z.string().trim().min(2).max(64),
  testName: z.string().trim().min(2).max(120),
});

const updateLabResultSchema = z.object({
  specimenStatus: z.enum(["collected", "processing", "final"]),
  resultValue: z.string().trim().min(1).max(64).optional(),
  unit: z.string().trim().min(1).max(32).optional(),
  referenceRange: z.string().trim().min(1).max(64).optional(),
});

export function createLabsRouter(store: HospitalStore, audit: AuditLog) {
  const router = Router();

  router.get(
    "/",
    requireRoles("patient", "doctor", "nurse", "lab_technician"),
    (req, res) => {
      const actor = getActor(res);
      const pagination = parsePagination(req);

      const visible = store.labOrders.filter((order) => {
        if (actor.role === "patient") {
          return (
            order.patientId === actor.patientId &&
            order.specimenStatus === "final"
          );
        }
        if (actor.role === "lab_technician") {
          return true;
        }
        const patient = store.patients.find((p) => p.id === order.patientId);
        if (!patient || patient.consentStatus === "revoked") {
          return false;
        }
        if (actor.role === "doctor") {
          return order.orderedByDoctorId === actor.userId;
        }
        return patient.department === actor.department;
      });

      sendList(res, visible, pagination);
    }
  );

  router.post("/", requireRoles("doctor"), (req, res) => {
    const actor = getActor(res);
    const body = validateBody(createLabOrderSchema, req);
    const patient = store.patients.find((p) => p.id === body.patientId);

    if (!patient) {
      throw notFound("Patient record not found.");
    }

    if (patient.consentStatus === "revoked") {
      audit.record({
        requestId: getRequestId(res),
        actorId: actor.userId,
        actorRole: actor.role,
        action: "CREATE_LAB_ORDER",
        resourceType: "lab_order",
        resourceId: patient.id,
        outcome: "denied",
        reason: "consent_revoked",
      });
      throw forbidden("Cannot create lab order when patient consent is revoked.");
    }

    const now = new Date().toISOString();
    const order = {
      id: store.nextId("LAB"),
      patientId: patient.id,
      orderedByDoctorId: actor.userId,
      testName: body.testName,
      specimenStatus: "ordered" as const,
      orderedAt: now,
      updatedAt: now,
    };

    store.labOrders.push(order);

    audit.record({
      requestId: getRequestId(res),
      actorId: actor.userId,
      actorRole: actor.role,
      action: "CREATE_LAB_ORDER",
      resourceType: "lab_order",
      resourceId: order.id,
      outcome: "allowed",
    });

    sendData(res, 201, order);
  });

  router.patch("/:id/result", requireRoles("lab_technician"), (req, res) => {
    const actor = getActor(res);
    const order = store.labOrders.find((o) => o.id === req.params.id);

    if (!order) {
      throw notFound("Lab order not found.");
    }

    const body = validateBody(updateLabResultSchema, req);

    if (
      body.specimenStatus === "final" &&
      (!body.resultValue || !body.unit || !body.referenceRange)
    ) {
      throw badRequest(
        "Finalized lab results require resultValue, unit, and referenceRange."
      );
    }

    order.specimenStatus = body.specimenStatus;
    if (body.resultValue !== undefined) {
      order.resultValue = body.resultValue;
    }
    if (body.unit !== undefined) {
      order.unit = body.unit;
    }
    if (body.referenceRange !== undefined) {
      order.referenceRange = body.referenceRange;
    }
    order.updatedAt = new Date().toISOString();

    audit.record({
      requestId: getRequestId(res),
      actorId: actor.userId,
      actorRole: actor.role,
      action: "UPDATE_LAB_RESULT",
      resourceType: "lab_order",
      resourceId: order.id,
      outcome: "allowed",
    });

    sendData(res, 200, order);
  });

  return router;
}
