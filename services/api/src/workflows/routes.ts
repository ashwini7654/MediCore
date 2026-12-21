import { Router } from "express";
import { z } from "zod";
import { getActor, requireRoles } from "../core/auth.js";
import { getRequestId, sendData } from "../core/http.js";
import { asyncHandler, validateBody } from "../core/validate.js";
import {
  startBookingWorkflowSchema,
  type CareWorkflowGraph,
} from "./agent-graph.js";
import type { CareWorkflowEngine } from "./engine.js";

const bookSchema = z.object({
  patientId: z.string().trim().min(2).max(64),
  doctorId: z.string().trim().min(2).max(64),
  department: z.string().trim().min(2).max(64),
  startTime: z.string().datetime(),
  endTime: z.string().datetime(),
  timeZone: z.string().trim().min(1).max(64).default("UTC"),
  reason: z.string().trim().min(2).max(240),
  waitlisted: z.boolean().default(false),
  requireScheduleMatch: z.boolean().default(false),
  idempotencyKey: z.string().trim().min(4).max(128).optional(),
});

const rxStatusSchema = z.object({
  status: z.enum(["active", "hold", "completed"]),
});

const labStatusSchema = z.object({
  specimenStatus: z.enum(["collected", "processing", "final"]),
  resultValue: z.string().trim().min(1).max(64).optional(),
  unit: z.string().trim().min(1).max(32).optional(),
  referenceRange: z.string().trim().min(1).max(64).optional(),
});

const decisionSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  rationale: z.string().trim().min(3).max(240),
});

export function createWorkflowsRouter(
  engine: CareWorkflowEngine,
  graph: CareWorkflowGraph
) {
  const router = Router();

  router.post(
    "/appointments/book",
    requireRoles("patient", "receptionist", "doctor", "admin"),
    asyncHandler(async (req, res) => {
      const actor = getActor(res);
      const body = validateBody(bookSchema, req);
      const result = await engine.bookAppointment(actor, getRequestId(res), body);
      sendData(res, result.replayed ? 200 : 201, result);
    })
  );

  router.post(
    "/appointments/:id/cancel",
    requireRoles("patient", "receptionist", "doctor", "admin"),
    asyncHandler(async (req, res) => {
      const actor = getActor(res);
      const result = await engine.cancelAndPromoteWaitlist(
        actor,
        getRequestId(res),
        String(req.params.id)
      );
      sendData(res, 200, result);
    })
  );

  router.patch(
    "/prescriptions/:id/status",
    requireRoles("doctor", "nurse"),
    (req, res) => {
      const actor = getActor(res);
      const body = validateBody(rxStatusSchema, req);
      const updated = engine.transitionPrescription(
        actor,
        getRequestId(res),
        String(req.params.id),
        body.status
      );
      sendData(res, 200, updated);
    }
  );

  router.patch(
    "/labs/:id/status",
    requireRoles("lab_technician"),
    (req, res) => {
      const actor = getActor(res);
      const body = validateBody(labStatusSchema, req);
      const updated = engine.transitionLabOrder(
        actor,
        getRequestId(res),
        String(req.params.id),
        body.specimenStatus,
        body
      );
      sendData(res, 200, updated);
    }
  );

  router.post(
    "/agent/start",
    asyncHandler(async (req, res) => {
      const actor = getActor(res);
      const body = validateBody(startBookingWorkflowSchema, req);
      const result = await graph.start(actor, getRequestId(res), body);
      sendData(res, result.replayed ? 200 : 201, result);
    })
  );

  router.post(
    "/agent/:runId/approve",
    asyncHandler(async (req, res) => {
      const actor = getActor(res);
      const body = validateBody(decisionSchema, req);
      const result = await graph.decideAndResume(
        actor,
        getRequestId(res),
        String(req.params.runId),
        body.decision,
        body.rationale
      );
      sendData(res, 200, result);
    })
  );

  router.get("/agent/:runId", (req, res) => {
    sendData(res, 200, graph.getCheckpoint(String(req.params.runId)));
  });

  return router;
}
