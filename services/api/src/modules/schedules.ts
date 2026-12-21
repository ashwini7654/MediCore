import { Router } from "express";
import { z } from "zod";
import type { AuditLog } from "../core/audit.js";
import { getActor, requireRoles } from "../core/auth.js";
import { badRequest, conflict } from "../core/errors.js";
import { getRequestId, parsePagination, sendData, sendList } from "../core/http.js";
import { intervalsOverlap, type HospitalStore } from "../core/store.js";
import { validateBody } from "../core/validate.js";

const createScheduleSchema = z.object({
  doctorId: z.string().trim().min(2).max(64),
  doctorName: z.string().trim().min(2).max(120),
  department: z.string().trim().min(2).max(64),
  startTime: z.string().datetime(),
  endTime: z.string().datetime(),
  timeZone: z.string().trim().min(1).max(64).default("UTC"),
  available: z.boolean().default(true),
});

export function createSchedulesRouter(store: HospitalStore, audit: AuditLog) {
  const router = Router();

  router.get(
    "/",
    requireRoles("patient", "receptionist", "doctor", "nurse", "admin"),
    (req, res) => {
      const pagination = parsePagination(req);
      const doctorId =
        typeof req.query.doctorId === "string" ? req.query.doctorId : undefined;
      const items = doctorId
        ? store.schedules.filter((s) => s.doctorId === doctorId)
        : store.schedules;

      sendList(res, items, pagination);
    }
  );

  router.post("/", requireRoles("doctor", "receptionist", "admin"), (req, res) => {
    const actor = getActor(res);
    const body = validateBody(createScheduleSchema, req);

    if (Date.parse(body.endTime) <= Date.parse(body.startTime)) {
      throw badRequest("Schedule endTime must be after startTime.");
    }

    const overlaps = store.schedules.some(
      (existing) =>
        existing.doctorId === body.doctorId &&
        intervalsOverlap(
          existing.startTime,
          existing.endTime,
          body.startTime,
          body.endTime
        )
    );

    if (overlaps) {
      throw conflict("Provider schedule overlaps an existing availability block.");
    }

    const schedule = {
      id: store.nextId("SCH"),
      ...body,
    };

    store.schedules.push(schedule);

    audit.record({
      requestId: getRequestId(res),
      actorId: actor.userId,
      actorRole: actor.role,
      action: "CREATE_SCHEDULE",
      resourceType: "schedule",
      resourceId: schedule.id,
      outcome: "allowed",
    });

    sendData(res, 201, schedule);
  });

  return router;
}
