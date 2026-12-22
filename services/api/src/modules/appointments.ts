import { Router } from "express";
import { z } from "zod";
import type { AuditLog } from "../core/audit.js";
import { getActor, requireRoles } from "../core/auth.js";
import { badRequest, conflict, forbidden, notFound } from "../core/errors.js";
import { getRequestId, parsePagination, sendData, sendList } from "../core/http.js";
import {
  intervalsOverlap,
  type AppointmentStatus,
  type HospitalStore,
} from "../core/store.js";
import { validateBody } from "../core/validate.js";

const createAppointmentSchema = z.object({
  patientId: z.string().trim().min(2).max(64),
  doctorId: z.string().trim().min(2).max(64),
  department: z.string().trim().min(2).max(64),
  startTime: z.string().datetime(),
  endTime: z.string().datetime(),
  reason: z.string().trim().min(2).max(240),
  waitlisted: z.boolean().default(false),
});

const updateStatusSchema = z.object({
  status: z.enum([
    "scheduled",
    "checked_in",
    "in_progress",
    "completed",
    "cancelled",
    "waitlisted",
  ]),
});

const ALLOWED_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  scheduled: ["checked_in", "cancelled", "waitlisted"],
  waitlisted: ["scheduled", "cancelled"],
  checked_in: ["in_progress", "cancelled"],
  in_progress: ["completed", "cancelled"],
  completed: [],
  cancelled: [],
};

export function createAppointmentsRouter(
  store: HospitalStore,
  audit: AuditLog
) {
  const router = Router();

  router.get(
    "/",
    requireRoles("patient", "receptionist", "doctor", "nurse", "admin"),
    (req, res) => {
      const actor = getActor(res);
      const pagination = parsePagination(req);

      const visible = store.appointments.filter((apt) => {
        if (actor.role === "patient") {
          return apt.patientId === actor.patientId;
        }
        if (actor.role === "doctor") {
          return apt.doctorId === actor.userId;
        }
        if (actor.role === "nurse") {
          return apt.department === actor.department;
        }
        return true;
      });

      sendList(res, visible, pagination);
    }
  );

  router.post(
    "/",
    requireRoles("patient", "receptionist", "doctor", "admin"),
    (req, res) => {
      const actor = getActor(res);
      const body = validateBody(createAppointmentSchema, req);

      if (actor.role === "patient" && body.patientId !== actor.patientId) {
        throw forbidden("Patients may only book appointments for themselves.");
      }

      if (Date.parse(body.endTime) <= Date.parse(body.startTime)) {
        throw badRequest("Appointment endTime must be after startTime.");
      }

      const patient = store.patients.find((p) => p.id === body.patientId);
      if (!patient) {
        throw notFound("Patient record not found.");
      }

      if (!body.waitlisted) {
        const hasConflict = store.appointments.some(
          (existing) =>
            existing.doctorId === body.doctorId &&
            existing.status !== "cancelled" &&
            existing.status !== "waitlisted" &&
            intervalsOverlap(
              existing.startTime,
              existing.endTime,
              body.startTime,
              body.endTime
            )
        );

        if (hasConflict) {
          throw conflict(
            "Provider already has an overlapping appointment in that time slot."
          );
        }
      }

      const appointment = {
        id: store.nextId("APT"),
        patientId: body.patientId,
        doctorId: body.doctorId,
        department: body.department,
        startTime: body.startTime,
        endTime: body.endTime,
        reason: body.reason,
        status: (body.waitlisted
          ? "waitlisted"
          : "scheduled") as AppointmentStatus,
        createdAt: new Date().toISOString(),
      };

      store.appointments.push(appointment);

      audit.record({
        requestId: getRequestId(res),
        actorId: actor.userId,
        actorRole: actor.role,
        action: "CREATE_APPOINTMENT",
        resourceType: "appointment",
        resourceId: appointment.id,
        outcome: "allowed",
      });

      sendData(res, 201, appointment);
    }
  );

  router.patch(
    "/:id/status",
    requireRoles("patient", "receptionist", "doctor", "nurse", "admin"),
    (req, res) => {
      const actor = getActor(res);
      const appointment = store.appointments.find(
        (a) => a.id === req.params.id
      );

      if (!appointment) {
        throw notFound("Appointment not found.");
      }

      if (actor.role === "patient" && appointment.patientId !== actor.patientId) {
        throw forbidden("Patients may only update their own appointments.");
      }

      if (actor.role === "doctor" && appointment.doctorId !== actor.userId) {
        audit.record({
          requestId: getRequestId(res),
          actorId: actor.userId,
          actorRole: actor.role,
          action: "UPDATE_APPOINTMENT_STATUS",
          resourceType: "appointment",
          resourceId: appointment.id,
          outcome: "denied",
          reason: "not_assigned_provider",
        });
        throw forbidden("Doctors may only update their own appointments.");
      }

      if (actor.role === "nurse" && appointment.department !== actor.department) {
        audit.record({
          requestId: getRequestId(res),
          actorId: actor.userId,
          actorRole: actor.role,
          action: "UPDATE_APPOINTMENT_STATUS",
          resourceType: "appointment",
          resourceId: appointment.id,
          outcome: "denied",
          reason: "cross_department_access",
        });
        throw forbidden("Nurses may only update appointments in their department.");
      }

      const body = validateBody(updateStatusSchema, req);
      if (actor.role === "patient" && body.status !== "cancelled") {
        throw forbidden("Patients may only cancel their own appointments.");
      }

      if (!ALLOWED_TRANSITIONS[appointment.status].includes(body.status)) {
        throw conflict(
          `Cannot transition appointment from ${appointment.status} to ${body.status}.`
        );
      }

      appointment.status = body.status;

      audit.record({
        requestId: getRequestId(res),
        actorId: actor.userId,
        actorRole: actor.role,
        action: "UPDATE_APPOINTMENT_STATUS",
        resourceType: "appointment",
        resourceId: appointment.id,
        outcome: "allowed",
      });

      sendData(res, 200, appointment);
    }
  );

  return router;
}
